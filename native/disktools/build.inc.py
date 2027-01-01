# Insert after EDIT.COM (slot 15), before stamping the root directory.
# Indent this block inside main(). Start loader probes at slot 18.
for disk_index, disk_name in enumerate(('DISKCOPY', 'FORMAT'), 16):
    disk_obj = BUILD / (disk_name + '.o')
    disk_com = BUILD / (disk_name + '.COM')
    run('ca65', '-I', '.', '-D', disk_name + '=1', '-o', disk_obj, 'disktools/tool.s')
    run('ld65', '-C', 'disktools/tool.cfg', '-o', disk_com, disk_obj)
    disk_data = disk_com.read_bytes()
    assert disk_data.startswith(b'YX16') and len(disk_data) <= 16384
    next_cluster = add_file(image, disk_index, next_cluster,
                            (disk_name.ljust(8) + 'COM').encode('ascii'), disk_data, 0x20)
