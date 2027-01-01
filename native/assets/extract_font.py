"""Extract CCLIB16 from the original BBGCDOS 000.IMG FAT12 root directory."""
import argparse
from pathlib import Path
import struct


def extract(image):
    sector, per_cluster, reserved, copies, slots, total, _, fat_sectors = struct.unpack_from(
        '<HBHBHHBH', image, 11)
    root = (reserved + copies * fat_sectors) * sector
    data = root + ((slots * 32 + sector - 1) // sector) * sector
    cluster_bytes = sector * per_cluster
    fat = image[reserved * sector:(reserved + fat_sectors) * sector]
    size = 0
    for pos in range(root, root + slots * 32, 32):
        if image[pos] == 0:
            break
        if image[pos:pos + 11] == b'CCLIB16    ' and not image[pos + 11] & 0x18:
            cluster, size = struct.unpack_from('<HI', image, pos + 26)
            break
    if size != (128 + 81 * 94) * 32:
        raise ValueError('Missing or unexpected CCLIB16 directory entry')
    result = bytearray()
    seen = set()
    while len(result) < size:
        start = data + (cluster - 2) * cluster_bytes
        end = start + cluster_bytes
        if cluster < 2 or cluster in seen or end > min(len(image), total * sector):
            raise ValueError('Invalid CCLIB16 cluster chain')
        seen.add(cluster)
        result.extend(image[start:end])
        entry = struct.unpack_from('<H', fat, cluster + cluster // 2)[0]
        cluster = entry >> 4 if cluster & 1 else entry & 0xfff
    if cluster < 0xff8:
        raise ValueError('Unexpected CCLIB16 chain length')
    return bytes(result[:size])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('image', type=Path)
    parser.add_argument('--output', type=Path, default=Path(__file__).with_name('CCLIB16'))
    args = parser.parse_args()
    args.output.write_bytes(extract(args.image.read_bytes()))
