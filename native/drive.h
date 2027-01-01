#define CARTRIDGE (*(unsigned char*)0x6dfc)
#define ROMDISK (*(unsigned char*)0x6dfd)
#define DRIVE (ROMDISK?'C':'A')
