"""Offline CPU emulation of our own TurnDot package. The SDK calls are test doubles.
This is not a CMF loader, watch firmware or radio emulator. No device interaction.
"""

import struct
from collections import deque

from unicorn import (
    UC_ARCH_ARM,
    UC_HOOK_CODE,
    UC_MODE_MCLASS,
    UC_MODE_THUMB,
    UC_PROT_EXEC,
    UC_PROT_READ,
    UC_PROT_WRITE,
    Uc,
)
from unicorn.arm_const import (
    UC_ARM_REG_LR,
    UC_ARM_REG_PC,
    UC_ARM_REG_R0,
    UC_ARM_REG_R1,
    UC_ARM_REG_R2,
    UC_ARM_REG_R3,
    UC_ARM_REG_SP,
    UC_CPU_ARM_CORTEX_M4,
)
from wp2apps import package

APP = 0x20000000
STACK = 0x20040000
TABLE = 0x10000000
GATES = TABLE + 0x1000
END = GATES + 64
SIZE = 466
R0 = UC_ARM_REG_R0
SP = UC_ARM_REG_SP
ARGS = (R0, UC_ARM_REG_R1, UC_ARM_REG_R2, UC_ARM_REG_R3)


def le(x):
    return struct.pack("<I", x)


def relocate(pkg):
    image = bytearray(pkg.image)
    for off in pkg.relocs:
        (word,) = struct.unpack_from("<I", image, off)
        assert word <= len(image)
        image[off : off + 4] = le(APP + word)
    return bytes(image)


class Arm:
    def __init__(self, raw, timeline, width=SIZE, minor=3):
        p = package.parse(raw)
        assert (
            p.name == "TurnDot"
            and p.kind == package.KIND_APP
            and package.models(p.image) == ["wp3"]
        )
        self.timeline = deque(timeline)
        self.q = deque()
        self.now = 0
        self.frames = {}
        self.receipts = []
        self.screen = bytearray(2 * SIZE * SIZE)
        self.shown = bytes(self.screen)
        self.flips = self.rects = 0
        self.exited = None
        cpu = self.cpu = Uc(UC_ARCH_ARM, UC_MODE_MCLASS | UC_MODE_THUMB)
        cpu.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_M4)
        cpu.mem_map(APP, package.APP_SIZE)
        cpu.mem_write(APP, relocate(p))
        cpu.mem_map(STACK, 8192, UC_PROT_READ | UC_PROT_WRITE)
        cpu.mem_write(STACK, b"\xa5" * 8192)
        cpu.mem_map(TABLE, 8192)
        cpu.mem_write(
            TABLE,
            struct.pack("<4H", 1, minor, width, SIZE)
            + b"".join(le(GATES + 2 * i + 1) for i in range(16)),
        )
        cpu.mem_write(GATES, b"\x70\x47" * 36)  # bx lr on each simulated SDK return
        cpu.mem_protect(TABLE, 8192, UC_PROT_READ | UC_PROT_EXEC)
        cpu.reg_write(SP, STACK + 8192)
        cpu.reg_write(UC_ARM_REG_LR, END + 1)
        cpu.reg_write(R0, TABLE)
        cpu.hook_add(UC_HOOK_CODE, self.gate, begin=GATES, end=END)
        self.entry = APP + p.entry + 1

    def wait(self, timeout):
        deadline = 10**12 if timeout == 0xFFFFFFFF else self.now + timeout
        while self.timeline:
            at, kind, arg = self.timeline[0]
            if at > deadline:
                self.now = deadline
                return None
            self.now = at
            self.timeline.popleft()
            if kind == "shot":
                self.frames[arg] = self.shown
            elif kind == "m":
                self.q.append(arg)
                while self.timeline and self.timeline[0][:2] == (at, "m"):
                    self.q.append(self.timeline.popleft()[2])
                assert len(self.q) <= 4
                return (7, len(arg), 0, 0)
            elif kind == "c":
                return (3, 0, 0, arg)
            elif kind == "b":
                return (4, 0, 0, 0)
            elif kind == "down":
                return (1, 233, 233, 0)
            elif kind == "p":
                return (arg, 0, 0, 0)
            else:
                raise AssertionError(kind)
        raise AssertionError("No exit in script")

    def gate(self, cpu, pc, size, _):
        if pc == END:
            self.exited = cpu.reg_read(R0)
            cpu.emu_stop()
            return
        slot = (pc - GATES) // 2
        if slot == 0:  # fill_rect
            x, y, w, h = cpu.reg_read_batch(ARGS)
            assert x + w <= SIZE and y + h <= SIZE and w > 0 and h > 0, (x, y, w, h)
            row = cpu.mem_read(cpu.reg_read(SP), 2) * w
            for j in range(y, y + h):
                start = (SIZE * j + x) * 2
                self.screen[start : start + 2 * w] = row
            self.rects += 1
        elif slot == 2:  # present
            self.flips += 1
            self.shown = bytes(self.screen)
        elif slot == 3:  # next_event
            addr = cpu.reg_read(R0)
            result = self.wait(cpu.reg_read(UC_ARM_REG_R1))
            if result:
                cpu.mem_write(addr, struct.pack("<Bxhhh", *result))
            cpu.reg_write(R0, int(result is not None))
        elif slot == 5:
            cpu.reg_write(R0, self.now)  # millis
        elif slot == 7:
            addr, length = cpu.reg_read(R0), cpu.reg_read(UC_ARM_REG_R1)
            assert length == 16
            self.receipts.append(bytes(cpu.mem_read(addr, length)))
            cpu.reg_write(R0, 0)
        elif slot == 8:  # receive
            msg = self.q.popleft() if self.q else b""
            assert len(msg) <= cpu.reg_read(UC_ARM_REG_R1)
            if msg:
                cpu.mem_write(cpu.reg_read(R0), msg)
            cpu.reg_write(R0, len(msg))
        else:
            raise AssertionError(f"unexpected SDK slot {slot}")

    def run(self, expected=0):
        self.cpu.emu_start(self.entry, 0, timeout=45_000_000, count=80_000_000)
        assert self.exited == expected & 0xFFFFFFFF, (
            self.exited,
            self.cpu.reg_read(UC_ARM_REG_PC),
        )
        assert not self.timeline and not self.q
        stack = self.cpu.mem_read(STACK, 8192)
        self.stack_written = len(stack.lstrip(b"\xa5"))
        assert self.stack_written < 6144
        return self
