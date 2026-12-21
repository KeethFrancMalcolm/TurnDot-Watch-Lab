"""SDK application packer. Offline only. No installer, loader or firmware."""

import json
from pathlib import Path

from wp2apps import icon, package

build = Path("build")
elf = (build / "turndot.elf").read_bytes()
image = (build / "turndot.bin").read_bytes()
app = package.pack(
    image,
    name="TurnDot",
    version=600,
    kind=package.KIND_APP,
    entry=package.check_elf(image, elf),
    relocs=package.relocations(elf),
    abi_minor=package.abi_minor(image, elf),
)
p = package.parse(app)
assert p.kind == package.KIND_APP and package.models(p.image) == ["wp3"]
assert p.image == image and p.abi_minor == 3 and icon.parse(p.image) is not None
(build / "TurnDot-0.6.0.wp2app").write_bytes(app)
metadata = {
    "name": p.name,
    "version": p.version,
    "kind": "application",
    "models": package.models(p.image),
    "abi": f"{p.abi}.{p.abi_minor}",
    "entry": p.entry,
    "icon": "96x96",
    "relocations": len(p.relocs),
    "bytes": len(app),
    "loaded_bytes": len(image),
    "limit_bytes": package.APP_SIZE,
}
print(json.dumps(metadata))
(build / "package.json").write_text(json.dumps(metadata, indent=2) + "\n")
