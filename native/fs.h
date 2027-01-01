#ifndef YXDOS_FS_H
#define YXDOS_FS_H

#define SECTOR_BYTES 512u
#define FAT_EOF 0x0fffu
#define FS_OK 0
#define FS_IO 1
#define FS_NOT_FOUND 2
#define FS_EXISTS 3
#define FS_FULL 4
#define FS_INVALID 5
#define FS_PROTECTED 6
#define FS_DRIVE 7
#define FS_PATH 8
#define FS_NOT_EMPTY 9
#define FS_SYNTAX 10

extern unsigned char sector[SECTOR_BYTES];
unsigned char fs_disk_changed(void);
#ifdef __CC65__
#define DISK_CALL __fastcall__
#else
#define DISK_CALL
#endif
unsigned char DISK_CALL disk_read(unsigned lba);
unsigned char DISK_CALL disk_write(unsigned lba);

struct file_entry {
    unsigned char name[11];
    unsigned char attr;
    unsigned first;
    unsigned long size;
    unsigned date, time;
    unsigned slot;
    unsigned lba;
};

unsigned char __fastcall__ fs_clock(unsigned char op);
unsigned char fs_load_font(void);
unsigned char __fastcall__ fs_glyph(unsigned code);
unsigned char fs_mount(void);
unsigned char fs_name(const char *input, unsigned char *name);
unsigned char fs_entry(unsigned slot, struct file_entry *file);
unsigned char fs_find(const unsigned char *name, struct file_entry *file);
unsigned char fs_create(const unsigned char *name, struct file_entry *file);
unsigned char fs_rename(struct file_entry *file, const unsigned char *name);
unsigned char fs_delete(struct file_entry *file);
unsigned char fs_read(unsigned cluster, unsigned *next);
unsigned char fs_append(struct file_entry *file, unsigned *tail, unsigned bytes);
unsigned char fs_free(unsigned *count);
unsigned char fs_chdir(const char *name);
unsigned char fs_mkdir(const unsigned char *name);
unsigned char fs_rmdir(struct file_entry *file);
unsigned fs_directory(void);
void fs_select(unsigned cluster);
unsigned char fs_label(unsigned char *name);
unsigned char fs_commit(struct file_entry *file);
unsigned char fs_attrib(struct file_entry *file, unsigned char attr);
unsigned char fs_release(unsigned cluster);

extern unsigned char fs_readonly;
unsigned char fs_finish(unsigned char status);
#endif