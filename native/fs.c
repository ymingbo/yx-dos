#include <string.h>
#include "fs.h"
#include "drive.h"

/* Two validated FAT12 profiles. Journal each changed metadata sector once.
 * Sector cursors keep the FAT12 cluster in bits 0..11 and offset in 12..13. */
#define FAT_SECTORS ((ROOT_LBA-1u)>>1)
#pragma bss-name(push,"FONTCHAIN")
static unsigned char ROOT_SLOTS,ROOT_LBA,DATA_LBA,spc;
static unsigned LAST_CLUSTER;
#pragma bss-name(pop)
unsigned char fs_readonly;
#pragma bss-name(push,"FSWORK")
static unsigned undo_lba[30];
static unsigned char before[512];
#pragma bss-name(pop)
static unsigned char undo_count;
extern void __fastcall__ store_page(unsigned page);
extern void __fastcall__ fetch_page(unsigned page);
#define JOURNAL 832u /* program bank 27, outside resident font and dictionaries */
static unsigned current_directory;
static unsigned long volume_id;
static unsigned char saved_sector[SECTOR_BYTES];
static const unsigned char dot[11] = ".          ";
static const unsigned char dotdot[11] = "..         ";

static unsigned char fat_get(unsigned cluster, unsigned *next);
static unsigned char fat_set(unsigned cluster, unsigned value);
static unsigned char fat_scan(unsigned *count, unsigned char first_only);
static unsigned char valid_cluster(unsigned cluster);

static unsigned word(const unsigned char *p)
{
    return p[0] | ((unsigned)p[1] << 8);
}

static unsigned char disk_changed;

/* Which LBA currently sits in the shared sector buffer. fs_glyph reads the font
   from disk while dir is still walking the directory, so anything that assumes
   the buffer still holds a particular sector has to re-load it first. */
static unsigned sector_lba;
static unsigned char sector_lba_valid;

#pragma code-name(push,"ASCIIFONT")
static unsigned char disk_load(unsigned lba)
{
    if (sector_lba_valid && sector_lba == lba) return 0;
    if (disk_read(lba)) return FS_IO;
    sector_lba = lba;
    sector_lba_valid = 1;
    return 0;
}

#pragma code-name(pop)
#pragma code-name(push,"EDITOR")
static void putword(unsigned char *p, unsigned value)
{
    p[0] = (unsigned char)value;
    p[1] = (unsigned char)(value >> 8);
}

#pragma code-name(pop)
#include "clock.inc"
static unsigned root_tag(void);
/* Verify the two FATs before allocating storage, including unlinked data. */
static unsigned char writable(void)
{
    unsigned char i;
    if(fs_readonly)return FS_PROTECTED;
    if(undo_count)return FS_OK;
    sector_lba_valid=0;
    store_page(JOURNAL+30);
    for(i=1;i<=FAT_SECTORS;i++){
        if(disk_read(i))goto bad;
        memcpy(before,sector,512);
        if(disk_read(i+FAT_SECTORS)||memcmp(sector,before,512))goto bad;
    }
    fetch_page(JOURNAL+30);
    return FS_OK;
bad:
    fetch_page(JOURNAL+30);
    fs_readonly=1;
    return FS_IO;
}
static unsigned char write_sector(unsigned lba)
{
    unsigned char i;
    if (writable() || !lba || lba>=2880) return FS_PROTECTED;
    sector_lba_valid=0;
    for(i=0;i<undo_count;i++) if(undo_lba[i]==lba) break;
    if(i==undo_count){
        if(i>=30)return FS_FULL;
        memcpy(before,sector,512);
        if(disk_read(lba))return FS_IO;
        store_page(JOURNAL+i);
        memcpy(sector,before,512);
        undo_lba[undo_count++]=lba;
    }
    return disk_write(lba);
}

unsigned char fs_finish(unsigned char status)
{
    unsigned char i;
    if(status){
        while(undo_count){
            i=--undo_count;
            fetch_page(JOURNAL+i);
            if(disk_write(undo_lba[i])){fs_readonly=1;status=FS_IO;}
        }
    }
    if(undo_count && spc==4 && !disk_read(ROOT_LBA))volume_id=root_tag();
    undo_count=0;sector_lba_valid=0;
    return status;
}

static unsigned cluster_lba(unsigned cluster)
{
    return DATA_LBA+(cluster-2)*spc;
}

/* Newly allocated data is unreachable until the directory commit. */
static unsigned char zero_cluster(unsigned cluster)
{
    unsigned char i;
    if(fs_readonly)return FS_PROTECTED;
    sector_lba_valid=0;
    memset(sector,0,512);
    for(i=0;i<spc;i++)if(disk_write(cluster_lba(cluster)+i))return FS_IO;
    return FS_OK;
}

/* These BBG volumes share a zero serial. Re-read a directory fingerprint
 * on each mount so a stable disk retains the selected subdirectory. */
#pragma code-name(push,"LOW")
static unsigned root_tag(void)
{
    unsigned tag=1,i=512;
    do {tag=(tag<<5)-tag+sector[--i];} while(i);
    return tag;
}
#pragma code-name(pop)
#ifdef __CC65__
extern void __fastcall__ geometry(unsigned char sectors);
#else
#define geometry(s) ((void)0)
#endif
extern void disk_idle(void);
unsigned char fs_mount(void)
{
    unsigned long mounted_id;
    unsigned char prev=spc;
    fs_readonly=1;
    sector_lba_valid=0;
    geometry(18);
    if (disk_load(0)) {
        disk_idle();geometry(9);
        if(disk_load(0)){geometry(18);return FS_IO;}
    }
    if (word(sector+11)!=512 || word(sector+14)!=1 || sector[16]!=2 ||
        (word(sector+19)!=2880 && (word(sector+19)!=1440 || sector[24]!=9 || sector[13]!=4)) || sector[18] || sector[23]) return FS_INVALID;
    if (sector[13]==1 && sector[17]==224 && sector[22]==9) fs_readonly=ROMDISK;
    else if (sector[13]!=4 || sector[17]!=208 || sector[22]!=3) return FS_INVALID;
    spc=sector[13];
    ROOT_SLOTS=sector[17];
    ROOT_LBA=1+2*sector[22];
    DATA_LBA=ROOT_LBA+(ROOT_SLOTS>>4);
    LAST_CLUSTER=1+(word(sector+19)-DATA_LBA)/spc;
    geometry(word(sector+19)==1440?9:18);
    mounted_id = word(sector + 39) | ((unsigned long)word(sector + 41) << 16);
    if (spc==4) {
        if (disk_load(ROOT_LBA)) return FS_IO;
        mounted_id=root_tag();
        fs_readonly=0;
    }
    if (prev!=spc || volume_id != mounted_id) { current_directory = 0; disk_changed = 1; }
    volume_id = mounted_id;
    return FS_OK;
}

unsigned char fs_disk_changed(void)
{
    unsigned char changed = disk_changed;
    disk_changed = 0;
    return changed;
}

unsigned char fs_name(const char *input, unsigned char *name)
{
    unsigned char pos = 0, part = 0, ch;
    memset(name, ' ', 11);
    if (!*input) return FS_INVALID;
    while ((ch = (unsigned char)*input++) != 0) {
        if (ch == '.' && !part && pos) {
            pos = 8;
            part = 1;
            if (!*input) return FS_INVALID;
            continue;
        }
        if (ch >= 'a' && ch <= 'z') ch -= 'a' - 'A';
        if (ch <= ' ' || ch >= 127 || strchr("\"*+,./:;<=>?[\\]|", ch) ||
            pos >= (part ? 11 : 8)) return FS_INVALID;
        name[pos++] = ch;
    }
    return FS_OK;
}

static unsigned char dir_lba(unsigned slot, unsigned *lba, unsigned *last)
{
    unsigned cluster = current_directory, next;
    if (!cluster) {
        if (slot >= ROOT_SLOTS) return FS_NOT_FOUND;
        *lba = ROOT_LBA + (slot >> 4);
        return FS_OK;
    }
    slot >>= 4;
    while (slot >= spc) {
        if (fat_get(cluster, &next)) return FS_IO;
        if (!valid_cluster(next)) {
            if (last) *last = cluster;
            return next >= 0xff8u ? FS_NOT_FOUND : FS_INVALID;
        }
        cluster = next;
        slot -= spc;
    }
    *lba = DATA_LBA + (cluster - 2)*spc + slot;
    return FS_OK;
}

static unsigned char *dir_ptr(unsigned slot)
{
    return sector + ((slot & 15u) << 5);
}

static void decode(unsigned slot, unsigned lba, struct file_entry *file, const unsigned char *p)
{
    memcpy(file->name, p, 11);
    file->attr = p[11];
    file->first = word(p + 26);
    file->size = word(p + 28) | ((unsigned long)word(p + 30) << 16);
    file->date = word(p + 24);
    file->time = word(p + 22);
    file->slot = slot & 15u;
    file->lba = lba;
}

unsigned char fs_entry(unsigned slot, struct file_entry *file)
{
    unsigned char *p;
    unsigned lba;
    unsigned char status;
    status = dir_lba(slot, &lba, 0);
    if (status) return status;
    if (disk_load(lba)) return FS_IO;
    p = dir_ptr(slot);
    if (!p[0]) return FS_NOT_FOUND;
    file->attr = 0x08;
    if (p[0] != 0xe5 && !(p[11] & 0x08)) decode(slot, lba, file, p);
    return FS_OK;
}

unsigned char fs_find(const unsigned char *name, struct file_entry *file)
{
    unsigned slot, lba = 0;
    unsigned char *p;
    unsigned char status;
    for (slot = 0; slot < 45568u; ++slot) {
        status = dir_lba(slot, &lba, 0);
        if (status) return status;
        if (disk_load(lba)) return FS_IO;
        p = dir_ptr(slot);
        if (!p[0]) break;
        if (p[0] != 0xe5 && !(p[11] & 0x08) && !memcmp(name, p, 11)) {
            decode(slot, lba, file, p);
            return FS_OK;
        }
    }
    return FS_NOT_FOUND;
}

static unsigned char allocate(unsigned *cluster)
{
    if (fat_scan(cluster, 1)) return FS_IO;
    if (!*cluster) return FS_FULL;
    return fat_set(*cluster, FAT_EOF);
}

static unsigned char create_entry(const unsigned char *name, struct file_entry *file,
                                  unsigned char attributes, unsigned first_cluster)
{
    unsigned slot, lba = 0, last = 0, extra;
    unsigned char *p;
    unsigned char status = fs_find(name, file);
    if (status != FS_NOT_FOUND) return status ? status : FS_EXISTS;
    for (slot = 0; slot < 45568u; ++slot) {
        if (!(slot & 15u)) {
            status = dir_lba(slot, &lba, &last);
            if (status == FS_NOT_FOUND) {
                if (!last) return FS_FULL;
                status = allocate(&extra);
                if (status) return status;
                lba = cluster_lba(extra);
                if (zero_cluster(extra) || fat_set(last, extra)) return FS_IO;
                sector_lba_valid=0;
                memset(sector, 0, SECTOR_BYTES);
            } else if (status) return status;
            else if (disk_load(lba)) return FS_IO;
        }
        p = dir_ptr(slot);
        if (!p[0] || p[0] == 0xe5) {
            memset(p, 0, 32);
            memcpy(p, name, 11);
            p[11] = attributes;
            putword(p + 26, first_cluster);
            stamp(p,1);
            decode(slot, lba, file, p);
            return write_sector(lba) ? FS_IO : FS_OK;
        }
    }
    return FS_FULL;
}

unsigned char fs_create(const unsigned char *name, struct file_entry *file)
{
    return create_entry(name, file, 0x20, 0);
}

static unsigned char fat_get_cached(unsigned cluster, unsigned *next, unsigned *loaded)
{
    unsigned offset = cluster + (cluster >> 1);
    unsigned lba = 1 + (offset >> 9);
    unsigned idx = offset & 511u;
    unsigned value;
    if (*loaded != lba && disk_load(lba)) return FS_IO;
    value = sector[idx];
    if (idx == 511 && disk_load(++lba)) return FS_IO;
    *loaded = lba;
    value |= (unsigned)sector[(idx + 1) & 511u] << 8;
    *next = cluster & 1u ? value >> 4 : value & 0xfffu;
    return FS_OK;
}

static unsigned char fat_get(unsigned cluster, unsigned *next)
{
    unsigned loaded = 0;
    return fat_get_cached(cluster, next, &loaded);
}


#define FONT_ASCII_SLOTS 128u
#define FONT_LEVEL_ONE_FIRST (FONT_ASCII_SLOTS + 9u * 94u)
#pragma bss-name(push, "FONTCHAIN")
static unsigned font_sectors[484];
#pragma bss-name(pop)

extern unsigned char ram_probe(void);
extern void __fastcall__ store_page(unsigned page);
extern void __fastcall__ fetch_page(unsigned page);
extern void __fastcall__ read_bitmap(unsigned index);

static unsigned char font_loaded, large_ram, ready_mask;
static unsigned resident_end;
#include "font-pages.inc"
/* Zero is fast automatic mode. Keep menu pages while warming other
   glyphs in their own 512-byte slots on the first successful read. */
#pragma bss-name(push,"FSWORK")
static unsigned char warm[61];
static const unsigned char initial[61]={0,0,0,0,0,0,0,64,162,4,64,18,4,10,130,2,68,26,40,0,32,81,86,132,0,54,100,8,0,225,23,78,128,103,5,146,32,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0};
#pragma bss-name(pop)
static const unsigned char page_bit[8]={1,2,4,8,16,32,64,128};
static unsigned char is_warm(unsigned block){
    if(block<4)return 1;
    return warm[block>>3] & page_bit[block&7];
}
static unsigned char cached_page(unsigned block){
    if(!resident_end)return is_warm(block);
    if(block<4 || !large_ram || resident_end>128)return block<resident_end;
    return cache_pages[resident_end==128][block>>3] & (page_bit[block&7]);
}
static unsigned last_glyph_block;
unsigned char __fastcall__ ime_sector(unsigned char page);
static unsigned long font_volume;
extern void disk_idle(void);

unsigned char __fastcall__ font_select(unsigned char mode)
{
    if(mode!=5 && spc!=1)return FS_INVALID;
    if(mode>1 && mode<5 && !ram_probe())return FS_FULL;
    font_loaded=ready_mask=0;
    resident_end=mode==1?4:mode==2?128:mode==3?296:mode==4?484:0;
    return FS_OK;
}
unsigned char fs_load_font(void)
{
    struct file_entry file;
    unsigned directory = current_directory;
    unsigned cluster, next, i, fat_lba = 0;
    unsigned char status;
    if (font_loaded) return FS_OK;
    if (spc!=1) return FS_INVALID;
    fs_select(0);
    status = fs_find((const unsigned char *)"CCLIB16    ", &file);
    fs_select(directory);
    if (status) return status;
    if ((file.attr & 0x10) || file.size != 247744UL) return FS_INVALID;
    cluster = file.first;
    for (i = 0; i < 484; ++i) {
        if (!valid_cluster(cluster)) return FS_INVALID;
        font_sectors[i] = DATA_LBA + cluster - 2;
        if (i + 1 == 484) break;
        if (fat_get_cached(cluster, &next, &fat_lba)) return FS_IO;
        cluster = next;
    }
    large_ram = ram_probe();
    if(CARTRIDGE && ROMDISK) resident_end=484;
    memcpy(warm,initial,sizeof(warm));
    if(!large_ram)resident_end=4;
    last_glyph_block=0xffff;
    font_volume = volume_id;
    /* Printable ASCII is in pages 1..3. Page 0 remains the small RAM cache. */
    /* Two monotone runs on the distribution disk, logical FAT order
       remains authoritative for copies and fragmented disks. */
    status=0;
again:
    for (i=1; i<484; ++i) {
        if(!cached_page(i))continue;
        if(large_ram && resident_end && (!is_warm(i))!=status)continue;
        if (disk_load(font_sectors[i])) return FS_IO;
        store_page(i);
        if (!large_ram && i==3) break;
    }
    if (large_ram && resident_end) {
        if(!status){status=1;goto again;}
        /* Optional prefetch, a missing dictionary must not disable Chinese. */
        memcpy((void*)0x7c00,"PINYIN  DAT",11);
        ime_sector(0);
        memcpy((void*)0x7c00,"WUBI86  DAT",11);
        ime_sector(0);
        disk_idle();
    }
    font_loaded = 1;
    return FS_OK;
}

unsigned char __fastcall__ fs_glyph(unsigned code)
{
    unsigned char high = code >> 8, low = (unsigned char)code;
    unsigned index, block;
    if (!font_loaded || low < 0xa1 || low > 0xfe) return FS_INVALID;
    if (high >= 0xb0 && high <= 0xf7)
        index = FONT_LEVEL_ONE_FIRST + (unsigned)(high - 0xb0u)*94u + low - 0xa1u;
    else if (high >= 0xa1 && high <= 0xa9)
        index = FONT_ASCII_SLOTS + (unsigned)(high - 0xa1u)*94u + low - 0xa1u;
    else return FS_INVALID;
    if (cached_page(index>>4)) read_bitmap(index);
    else {
        /* 128 KiB machines cannot hold CCLIB16. Leave sector untouched. */
        block = index >> 4;
        if (last_glyph_block != block) {
            if (spc!=1 || volume_id != font_volume) return FS_INVALID;
            memcpy((void*)0xea00,sector,512);
            if (disk_read(font_sectors[block])) {
                memcpy(sector,(void*)0xea00,512);
                return FS_IO;
            }
            if(!resident_end){
                store_page(block);
                warm[block>>3]|=page_bit[block&7];
            }else {store_page(0);disk_idle();}
            memcpy(sector,(void*)0xea00,512);
            last_glyph_block = block;
        }
        read_bitmap(resident_end ? index & 15 : index);
    }
    return FS_OK;
}

static unsigned char fat_set(unsigned cluster, unsigned value)
{
    unsigned offset = cluster + (cluster >> 1);
    unsigned first = 1 + (offset >> 9);
    unsigned idx = offset & 511u;
    unsigned copy, lba;
    unsigned char low, high, odd = cluster & 1u;
    low = (unsigned char)(odd ? value << 4 : value);
    high = (unsigned char)(odd ? value >> 4 : value >> 8);
    sector_lba_valid = 0;
    for (copy = 0; copy < 2; ++copy) {
        lba = first + copy * FAT_SECTORS;
        if (disk_load(lba)) return FS_IO;
        sector[idx] = odd ? (sector[idx] & 0x0f) | low : low;
        if (idx == 511) {
            if (write_sector(lba)) return FS_IO;
            ++lba;
            if (disk_load(lba)) return FS_IO;
        }
        sector[(idx + 1) & 511u] = odd ? high : (sector[(idx + 1) & 511u] & 0xf0) | high;
        if (write_sector(lba)) return FS_IO;
    }
    return FS_OK;
}

static unsigned char valid_cluster(unsigned cluster)
{
    return cluster >= 2 && cluster <= LAST_CLUSTER;
}

#pragma code-name(push,"HIGH")
unsigned char fs_read(unsigned cluster, unsigned *next)
{
    unsigned char off=cluster>>12;
    unsigned cl=cluster & 0xfff;
    if (off>=spc || !valid_cluster(cl)) return FS_INVALID;
    if (off+1<spc) *next=cluster+0x1000;
    else if (fat_get(cl,next)) return FS_IO;
    else if(!valid_cluster(*next) && *next<0xff8)return FS_INVALID;
    return disk_load(DATA_LBA+(cl-2)*spc+off);
}

#pragma code-name(pop)
unsigned char fs_rename(struct file_entry *file, const unsigned char *name)
{
    struct file_entry other;
    unsigned char status;
    if (file->attr & 0x11) return FS_PROTECTED;
    if (!memcmp(file->name, name, 11)) return FS_OK;
    status = fs_find(name, &other);
    if (status != FS_NOT_FOUND) return status ? status : FS_EXISTS;
    if (disk_load(file->lba)) return FS_IO;
    memcpy(dir_ptr(file->slot), name, 11);
    return write_sector(file->lba) ? FS_IO : FS_OK;
}

unsigned char fs_release(unsigned cluster)
{
    unsigned next, steps = 0;
    if(!cluster)return FS_OK;
    while (valid_cluster(cluster) && ++steps <= LAST_CLUSTER) {
        if (fat_get(cluster, &next) || fat_set(cluster, 0)) return FS_IO;
        if(next>=0xff8)return FS_OK;
        cluster = next;
    }
    return FS_INVALID;
}

static unsigned char delete_entry(struct file_entry *file)
{
    if (file->attr & 0x01) return FS_PROTECTED;
    if (disk_load(file->lba)) return FS_IO;
    dir_ptr(file->slot)[0] = 0xe5;
    if (write_sector(file->lba)) return FS_IO;
    return fs_release(file->first);
}

unsigned char fs_delete(struct file_entry *file)
{
    if (file->attr & 0x10) return FS_PROTECTED;
    return delete_entry(file);
}

/* Save the caller's sector at the chosen cluster before updating metadata. */
unsigned char fs_append(struct file_entry *file, unsigned *tail, unsigned bytes)
{
    unsigned cluster;
    unsigned char offset=(unsigned)(file->size>>9)&(spc-1);
    if (writable())return FS_PROTECTED;
    if (!bytes)return FS_OK;
    if ((file->size & 511u) || bytes > SECTOR_BYTES) return FS_INVALID;
    /* Caller replaced the buffer with payload. Neither that payload nor
       the post-scan copy below belongs to the cached FAT sector. */
    sector_lba_valid = 0;
    if(offset){
        if(!valid_cluster(*tail))return FS_INVALID;
        if(bytes<512)memset(sector+bytes,0,512-bytes);
        if(disk_write(cluster_lba(*tail)+offset))return FS_IO;
        file->size+=bytes;
        return FS_OK;
    }
    memcpy(saved_sector, sector, bytes);
    if (fat_scan(&cluster, 1)) return FS_IO;
    if (!cluster) return FS_FULL;
    memset(sector, 0, SECTOR_BYTES);
    sector_lba_valid = 0;
    memcpy(sector, saved_sector, bytes);
    if (disk_write(cluster_lba(cluster)) || fat_set(cluster, FAT_EOF)) return FS_IO;
    if (*tail && fat_set(*tail, cluster)) {
        fat_set(cluster, 0);
        return FS_IO;
    }
    if (!file->first) file->first = cluster;
    file->size += bytes;
    *tail = cluster;
    return FS_OK;
}

unsigned char fs_commit(struct file_entry *file)
{
    unsigned char *p;
    if (disk_load(file->lba)) return FS_IO;
    p = dir_ptr(file->slot);
    stamp(p,0);
    putword(p + 26, file->first);
    putword(p + 28, (unsigned)file->size);
    putword(p + 30, (unsigned)(file->size >> 16));
    return write_sector(file->lba) ? FS_IO : FS_OK;
}

static unsigned char fat_scan(unsigned *count, unsigned char first_only)
{
    unsigned cluster, next, offset, idx, lba;
    unsigned loaded = 0;
    *count = 0;
    for (cluster = 2; cluster <= LAST_CLUSTER; ++cluster) {
        offset = cluster + (cluster >> 1);
        lba = 1 + (offset >> 9);
        idx = offset & 511u;
        if (loaded != lba) {
            if (disk_load(lba)) return FS_IO;
            loaded = lba;
        }
        next = sector[idx];
        if (idx == 511) {
            if (disk_load(++loaded)) return FS_IO;
        }
        next |= (unsigned)sector[(idx + 1) & 511u] << 8;
        next = cluster & 1u ? next >> 4 : next & 0xfffu;
        if (!next) {
            if (first_only) {
                *count = cluster;
                break;
            }
            ++*count;
        }
    }
    return FS_OK;
}

unsigned char fs_free(unsigned *count)
{
    if (fat_scan(count,0)) return FS_IO;
    *count *= spc; /* caller counts 512-byte sectors */
    return FS_OK;
}

unsigned char fs_chdir(const char *name)
{
    unsigned char key[11], status;
    struct file_entry file;
    if (!strcmp(name, ".") || (!current_directory && !strcmp(name, ".."))) return FS_OK;
    if (!strcmp(name, "\\") || !strcmp(name, "/")) {
        current_directory = 0;
        return FS_OK;
    }
    if (!strcmp(name, "..")) memcpy(key, dotdot, 11);
    else if (fs_name(name, key)) return FS_INVALID;
    status = fs_find(key, &file);
    if (status) return status;
    if (!(file.attr & 0x10) || (file.first && !valid_cluster(file.first))) return FS_INVALID;
    current_directory = file.first;
    return FS_OK;
}

unsigned fs_directory(void)
{
    return current_directory;
}

void fs_select(unsigned cluster)
{
    current_directory = cluster;
}

unsigned char fs_label(unsigned char *name)
{
    unsigned lba;
    unsigned char index, *p;
    for (lba = ROOT_LBA; lba < DATA_LBA; ++lba) {
        if (disk_load(lba)) return FS_IO;
        for (index = 0; index < 16; ++index) {
            p = dir_ptr(index);
            if (!p[0]) return FS_NOT_FOUND;
            if (p[0] != 0xe5 && p[11] == 8) {
                memcpy(name, p, 11);
                return FS_OK;
            }
        }
    }
    return FS_NOT_FOUND;
}

unsigned char fs_mkdir(const unsigned char *name)
{
    struct file_entry file;
    unsigned cluster;
    unsigned char status = fs_find(name, &file);
    if (status != FS_NOT_FOUND) return status ? status : FS_EXISTS;
    status = allocate(&cluster);
    if (status) return status;
    if(zero_cluster(cluster))return FS_IO;
    memset(sector, 0, SECTOR_BYTES);
    memcpy(sector, dot, 11);
    memcpy(sector + 32, dotdot, 11);
    sector[11] = sector[43] = 0x10;
    putword(sector + 26, cluster);
    putword(sector + 58, current_directory);
    status = disk_write(cluster_lba(cluster)) ? FS_IO : create_entry(name, &file, 0x10, cluster);
    if (status) fat_set(cluster, 0);
    return status;
}

unsigned char fs_rmdir(struct file_entry *file)
{
    unsigned cluster = file->first, next, steps = 0;
    unsigned char index, *entry;
    unsigned char status;
    if (!(file->attr & 0x10) || !valid_cluster(cluster)) return FS_INVALID;
    while (valid_cluster(cluster & 0xfff) && ++steps <= 2880) {
        status = fs_read(cluster, &next);
        if (status) return status;
        for (index = 0; index < 16; ++index) {
            entry = dir_ptr(index);
            if (!entry[0]) return delete_entry(file);
            if (entry[0] != 0xe5 && memcmp(entry, dot, 11) && memcmp(entry, dotdot, 11)) return FS_NOT_EMPTY;
        }
        if (next >= 0xff8u && next<=0xfff) return delete_entry(file);
        cluster = next;
    }
    return FS_INVALID;
}

/* Return the raw first cluster and byte size of a root-directory file. */


/* Simple fixed-address helpers for PINYIN.COM.
 * The COM writes an 11-byte FAT name to $E000-ish scratch at $E4? No:
 * use $EF00 name buffer and $EF10 32-byte entry buffer. */
unsigned char api_file_find(void)
{
    struct file_entry file;
    unsigned char status;
    status = fs_mount();
    if (status) return status;
    status = fs_find((const unsigned char *)0x7C00, &file);
    if (status) return status;
    if (file.attr & 0x10) return FS_INVALID;
    *(unsigned char *)0xE4 = file.first & 0xFF;
    *(unsigned char *)0xE5 = (file.first >> 8) & 0xFF;
    *(unsigned char *)0xE6 = (unsigned char)(file.size & 0xFF);
    *(unsigned char *)0xE7 = (unsigned char)((file.size >> 8) & 0xFF);
    *(unsigned char *)0xE8 = (unsigned char)((file.size >> 16) & 0xFF);
    *(unsigned char *)0xE9 = (unsigned char)((file.size >> 24) & 0xFF);
    return FS_OK;
}

unsigned char __fastcall__ api_file_next_sector(unsigned char index)
{
    struct file_entry file;
    unsigned char status;
    unsigned cluster, next;
    unsigned n = index;
    status = fs_mount();
    if (status) return status;
    status = fs_find((const unsigned char *)0x7C00, &file);
    if (status) return status;
    cluster = file.first;
    while (n--) {
        status = fs_read(cluster, &next);
        if (status) return status;
        cluster = next;
    }
    status = fs_read(cluster, &next);
    if (status) return status;
    memcpy((void *)0x6800, sector, SECTOR_BYTES);
    return FS_OK;
}

/* Only the resident input methods use this area above the display ring.
   Resolve FAT once per dictionary open, including fragmented files. */
#define IME_LBA ((unsigned *)0xf200)
static unsigned char ime_pages, dict_bit;
static unsigned dict_start;
extern void disk_idle(void);
unsigned char __fastcall__ ime_sector(unsigned char page)
{
    struct file_entry file;
    unsigned cluster, next, loaded = 0;
    unsigned char i, n;
    if (!page) {
        ime_pages = 0;
        dict_bit = 0;
        if (large_ram) {
            if (!memcmp((void*)0x7c00,"PINYIN  DAT",11)) dict_bit=1;
            if (!memcmp((void*)0x7c00,"WUBI86  DAT",11)) dict_bit=2;
        }
        dict_start = dict_bit==1 ? 512u : 640u;
        if (ready_mask & dict_bit) {
            fetch_page(dict_start);
            sector_lba_valid=0;
            goto ready;
        }
        if (fs_mount() || spc!=1 || fs_find((const unsigned char *)0x7c00, &file)) goto bad;
        if ((file.attr & 0x10) || file.size > 121UL*512 || file.size < 1024 || (file.size & 511)) goto bad;
        n = (unsigned)(file.size >> 9);
        cluster = file.first;
        for (i = 0; i < n; ++i) {
            if (!valid_cluster(cluster) || fat_get_cached(cluster,&next,&loaded)) goto bad;
            IME_LBA[i] = DATA_LBA + cluster - 2;
            cluster = next;
        }
        if (disk_load(IME_LBA[0]) || memcmp(sector,"IDX1",4) || sector[5] != n-1) goto bad;
        if (dict_bit) {
            store_page(dict_start);
            for (i=1; i<n; ++i) {
                if (disk_load(IME_LBA[i])) goto bad;
                store_page(dict_start+i);
            }
            ready_mask |= dict_bit;
            fetch_page(dict_start);
            sector_lba_valid=0;
        }
ready:
        memcpy((void *)0xf000,sector,512);
        ime_pages = sector[5];
        return 0;
    }
    if (page > ime_pages) goto bad;
    if (dict_bit) {
        fetch_page(dict_start+page);
        sector_lba_valid=0;
        return 0;
    }
    if (spc!=1 || disk_load(IME_LBA[page])) goto bad;
    disk_idle();
    return 0;
bad:
    ime_pages = 0;
    disk_idle();
    return FS_IO;
}

#ifdef __CC65__
#include "app-files.inc"
#endif

/* Read the cluster held in $E4/$E5 into $6800 and store its successor. */
unsigned char api_read_cluster(void)
{
    unsigned char status;
    unsigned cluster, next;
    cluster = word((const void *)0xE4);
    status = fs_read(cluster, &next);
    if (status) return status;
    *(unsigned char *)0xE4 = next & 0xFF;
    *(unsigned char *)0xE5 = (next >> 8) & 0xFF;
    return FS_OK;
}
#ifdef __CC65__
/* cc65 2.19 crashes optimizing the directory attribute update. */
#pragma optimize(push, off)
#endif
/* Change only R/H/S/A. Preserve timestamps, reserved bits and file data. */
unsigned char fs_attrib(struct file_entry *file, unsigned char attr)
{
    unsigned char *p;
    if (fs_readonly) return FS_PROTECTED;
    if (disk_load(file->lba)) return FS_IO;
    p = dir_ptr(file->slot);
    if (!p[0] || p[0]==0xe5 || p[0]=='.' || (p[11]&8) ||
        memcmp(p,file->name,11) || p[11]!=file->attr) return FS_INVALID;
    attr = (p[11]&~0x27) | (attr&0x27);
    if (p[11]==attr) return FS_OK;
    p[11]=attr;
    return write_sector(file->lba);
}
#ifdef __CC65__
#pragma optimize(pop)
#endif