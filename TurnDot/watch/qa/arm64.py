"""Run our phone's renderer from the ARM64 APK in an isolated CPU model.
Only the two direct buffer JNI calls and standard C memory operations are simulated.
"""

from io import BytesIO
from pathlib import Path
import struct
from zipfile import ZipFile
from elftools.elf.elffile import ELFFile
from unicorn import UC_ARCH_ARM64, UC_MODE_ARM, UC_HOOK_CODE, Uc
from unicorn import arm64_const as regs

BASE = 0x100000
ENV = 0x200000
TABLE = ENV + 4096
TRAPS = ENV + 8192
STOP = TRAPS + 0x100
BUFFER = 0x400000
CAP = 256 + 466 * 466 * 4
STK = 0x600000
REGS = [getattr(regs, "UC_ARM64_REG_X" + str(i)) for i in range(6)]


def run(apk, out):
    with ZipFile(apk) as z:
        lib = z.read("lib/arm64-v8a/libturndot.so")
        for abi in ("x86_64", "x86", "arm64-v8a", "armeabi-v7a"):
            assert (
                z.read("lib/" + abi + "/libturndot.so")
                == Path("build/mobile", abi, "libturndot.so").read_bytes()
            )
    elf = ELFFile(BytesIO(lib))
    assert elf.get_machine_arch() == "AArch64"
    cpu = Uc(UC_ARCH_ARM64, UC_MODE_ARM)
    for begin, size in [
        (BASE, 0x30000),
        (ENV, 0x3000),
        (BUFFER, 0xE0000),
        (STK, 0x20000),
    ]:
        cpu.mem_map(begin, size)
    for seg in elf.iter_segments():
        if seg["p_type"] == "PT_LOAD":
            assert seg["p_align"] >= 16384
            cpu.mem_write(BASE + seg["p_vaddr"], seg.data())

    def put(addr, val):
        cpu.mem_write(addr, struct.pack("<Q", val))

    syms = elf.get_section_by_name(".dynsym")
    process = (
        BASE
        + syms.get_symbol_by_name("Java_lk_turndot_NativeFace_process")[0]["st_value"]
    )
    # Slots in the Android JNIEnv function table.
    put(ENV, TABLE)
    names = ["address", "capacity", "memset", "memcpy", "memcmp", "abort"]
    put(TABLE + 230 * 8, TRAPS)
    put(TABLE + 231 * 8, TRAPS + 4)
    cpu.mem_write(TRAPS, struct.pack("<I", 0xD65F03C0) * len(names))
    for rel in elf.get_section_by_name(".rela.plt").iter_relocations():
        name = syms.get_symbol(rel["r_info_sym"]).name
        assert rel["r_info_type"] == 1026 and name in names[2:]
        put(BASE + rel["r_offset"], TRAPS + 4 * names.index(name))

    def callback(uc, pc, size, user):
        name = names[(pc - TRAPS) // 4]
        a, b, n = [uc.reg_read(r) for r in REGS[:3]]
        result = a
        if name in ("address", "capacity"):
            assert a == ENV and b == 1
            result = CAP if name == "capacity" else BUFFER
        elif name == "abort":
            raise AssertionError("unexpected native abort")
        else:
            assert n <= CAP
            if name == "memset":
                uc.mem_write(a, bytes([b & 255]) * n)
            elif name == "memcpy":
                uc.mem_write(a, bytes(uc.mem_read(b, n)))
            else:
                x, y = uc.mem_read(a, n), uc.mem_read(b, n)
                result = (x > y) - (x < y)
        uc.reg_write(REGS[0], result)

    cpu.hook_add(UC_HOOK_CODE, callback, begin=TRAPS, end=STOP - 1)

    def event(kind, now=0, frame=b""):
        if frame:
            cpu.mem_write(BUFFER, frame)
        for reg, val in zip(REGS, [ENV, 0, 1, kind, now, len(frame)]):
            cpu.reg_write(reg, val)
        cpu.reg_write(regs.UC_ARM64_REG_LR, STOP)
        cpu.reg_write(regs.UC_ARM64_REG_SP, STK + 0x20000)
        cpu.emu_start(process, STOP, timeout=2_000_000)
        assert cpu.reg_read(regs.UC_ARM64_REG_PC) == STOP
        return cpu.reg_read(REGS[0]) & 0xFFFFFFFF

    assert event(0) == 1
    count = 0
    for row in (out / "wire.txt").read_text().splitlines():
        stamp, frame, receipt, label = row.split()
        status = event(7, int(stamp), bytes.fromhex(frame))
        assert status in (4, 5), status
        assert cpu.mem_read(BUFFER + 128, 16).hex() == receipt, label
        assert (
            cpu.mem_read(BUFFER + 256, CAP - 256)
            == (out / (label + ".bgra")).read_bytes()
        ), label
        count += 1
    print("APK ARM64 CPU replay passed for", count, "receipts and full phone frames.")
    return count
