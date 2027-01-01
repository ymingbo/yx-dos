#include <string.h>
#include "fs.h"
#include "drive.h"

extern void console_init(void);
extern void __fastcall__ console_putc(unsigned char ch);
extern unsigned char console_getc(void);
extern void console_clear(void);
extern unsigned char console_break(void);
extern void run_program(void);
extern void launch_exe(void);
extern void disk_idle(void);

#define LINE_MAX 79
#define PATH_MAX 63
#define VERSION "YX-DOS 1.0"
#define FILE_DIRECTORY 0x10

static char line[LINE_MAX + 1], batch_line[LINE_MAX + 1];
char cwd[PATH_MAX + 1] = "\\", resolved[PATH_MAX + 1];
static char prompt[20] = "$P$G";
static char batch[SECTOR_BYTES], expanded[LINE_MAX + 1];
extern unsigned char recall(char*,unsigned char);
static char batch_name[LINE_MAX + 1];
static const char *batch_args[10];
static unsigned batch_first, batch_next, batch_index;
static unsigned long batch_left, batch_size;
static unsigned char batch_end;
unsigned char redirecting, output_error;
static unsigned output_used, output_tail;
static struct file_entry output_file;
unsigned char output[SECTOR_BYTES];
unsigned directory_cluster;
unsigned char batch_active, batch_echo = 1;
unsigned char display_lower;
unsigned char key[11], pattern[11];
#pragma bss-name(push,"IMEVARS")
struct file_entry source, dest;
#pragma bss-name(pop)
static unsigned char command(char *text);
void shell_prompt_loop(void);

static void flush_output(void)
{
    if (!output_used || output_error) return;
    memcpy(sector, output, output_used);
    output_error = fs_append(&output_file, &output_tail, output_used);
    output_used = 0;
}

void put(unsigned char ch)
{
    if (!redirecting) { console_putc(ch); return; }
    if (ch == '\n') put('\r');
    if (output_error) return;
    output[output_used++] = ch;
    if (output_used == SECTOR_BYTES) flush_output();
}

void print(const char *text)
{
    while (*text) put(*text++);
}

#include "build/messages.h"
void message(unsigned char id)
{
    const char *s=chinese_active?zh_messages[id]:en_messages[id];
    if(ROMDISK && (id==MSG_NO_LABEL||id==MSG_LABEL||id==MSG_PATH)){
        while(*s && *s!='A')put(*s++);
        if(*s){put('C');++s;}
    }
    print(s);
}

void newline(void)
{
    put('\n');
}

/* Formatting helpers live in the loader's spare room: the kernel window is full. */
#pragma code-name (push, "FORMAT")
/* Right-aligned decimal with a comma every three digits, as BBGDOS prints sizes. */
void number(unsigned long value, unsigned char width)
{
    unsigned char digits[12], count = 0, i, length;
    do {
        digits[count++] = (unsigned char)('0' + value % 10);
        value /= 10;
    } while (value);
    length = count + (count - 1) / 3;
    for (i = length; i < width; ++i) put(' ');
    for (i = 0; i < count; ++i) {
        put(digits[count - 1 - i]);
        if (i < count - 1 && !((count - 1 - i) % 3)) put(',');
    }
}

void two_digits(unsigned char value)
{
    put('0' + value / 10);
    put('0' + value % 10);
}

void show_date(unsigned date)
{
    two_digits((date >> 5) & 15);
    put('-');
    two_digits(date & 31);
    put('-');
    two_digits(((date >> 9) + 80) % 100);
}

void name_out(const unsigned char *name)
{
    unsigned char i, ch;
    for (i = 0; i < 8 && name[i] != ' '; ++i) {
        ch = name[i];
        put(display_lower && ch >= 'A' && ch <= 'Z' ? ch + ('a' - 'A') : ch);
    }
    if (name[8] != ' ') {
        put('.');
        for (i = 8; i < 11 && name[i] != ' '; ++i) {
            ch = name[i];
            put(display_lower && ch >= 'A' && ch <= 'Z' ? ch + ('a' - 'A') : ch);
        }
    }
}
#pragma code-name (pop)

static char upper(char ch)
{
    return ch >= 'a' && ch <= 'z' ? ch - ('a' - 'A') : ch;
}

static char *skip(char *text)
{
    while (*text == ' ' || *text == '\t') ++text;
    return text;
}

static char *token(char **text)
{
    char *start = skip(*text), *end = start;
    while (*end && *end != ' ' && *end != '\t') ++end;
    if (*end) *end++ = 0;
    *text = end;
    return start;
}

extern unsigned char gb_tail, column, editing_mid;
extern unsigned char get_width(void);
extern void ime_detach(void);
#pragma code-name (push, "EDITOR")
/* GB2312 pairs occupy two bytes. A pair at the right edge needs a pad. */
static unsigned char position(const char *s, unsigned char end, unsigned char start)
{
    unsigned char i=0, p=start;
    while(i<end) {
        if ((unsigned char)s[i]>=0xa1) {
            if ((p&31)==31) ++p;
            ++p; ++i;
        }
        ++p; ++i;
    }
    return p-start;
}
static void move_cells(unsigned char from, unsigned char to)
{
    while(from>to) { console_putc(1); --from; }
    while(from<to) { console_putc(2); ++from; }
}
unsigned char read_line(char *buffer)
{
    unsigned char count=0, cursor=0, ch, n, low, i, old, pos=0, start=column;
    for (;;) {
        editing_mid=cursor<count;
        ch=console_getc();
        editing_mid=0;
        if (ch=='\r' || ch=='\n' || ch==3 || ch==26) {
            move_cells(pos,position(buffer,count,start));
            if(ch==3) print("^C");
            if(ch==3 || ch==26) count=0;
            break;
        }
        old=position(buffer,count,start);
        i=cursor;
        if(ch==0x81 || ch==0x83) {
            if(ch==0x81 && cursor) cursor-=(unsigned char)buffer[cursor-1]>=0xa1 ? 2:1;
            if(ch==0x83 && cursor<count) cursor+=(unsigned char)buffer[cursor]>=0xa1 ? 2:1;
        } else {
            if(ch==27 || (buffer==line && (ch==0x80 || ch==0x82))) {
                i=0;buffer[count]=0;count=cursor=0;
                if(buffer==line){count=cursor=recall(buffer,ch); }
            } else if(ch==8 || ch==127) {
                if(ch==8) {
                    if(!cursor) continue;
                    cursor-=(unsigned char)buffer[cursor-1]>=0xa1 ? 2:1;
                }
                if(cursor==count) continue;
                i=cursor;
                n=(unsigned char)buffer[i]>=0xa1 ? 2:1;
                count-=n;
                memmove(buffer+i,buffer+i+n,count-i);
            } else {
                low=gb_tail;
                if(!low) {
                    if(ch<32 || ch>=127) continue;
                    if(get_width()) {
                        low=ch==' '?0xa1:ch|0x80;
                        ch=ch==' '?0xa1:0xa3;
                    }
                }
                n=low?2:1;
                if(count+n>LINE_MAX) continue;
                memmove(buffer+i+n,buffer+i,count-i);
                buffer[cursor++]=ch;
                if(low) buffer[cursor++]=low;
                count+=n;
            }
            move_cells(pos,position(buffer,i,start));
            while(i<count) console_putc(buffer[i++]);
            pos=position(buffer,count,start);
            while(pos<old) { console_putc(' '); ++pos; }
        }
        n=position(buffer,cursor,start);
        move_cells(pos,n);
        pos=n;
    }
    buffer[count]=0;
    if(buffer==line) recall(buffer,0);
    newline();
    return ch;
}
#pragma code-name (pop)

 #pragma code-name(push,"LOW")
static void show_prompt(void)
{
    const char *p = prompt;
    while (*p) {
        if (*p != '$' || !p[1]) {
            console_putc(*p++);
            continue;
        }
        switch (upper(*++p)) {
        case 'P': print(ROMDISK?"C:":"A:"); print(cwd); break;
        case 'N': console_putc(DRIVE); break;
        case 'G': console_putc('>'); break;
        case 'L': console_putc('<'); break;
        case 'B': console_putc('|'); break;
        case 'Q': console_putc('='); break;
        case '_': newline(); break;
        case '$': console_putc('$'); break;
        }
        ++p;
    }
}

#pragma code-name(pop)
static unsigned char separator(char ch)
{
    return ch == '\\' || ch == '/';
}

/* Select the parent of a filename, or the directory named by the whole path. */
unsigned char resolve(const char *path, unsigned char parent, char *leaf)
{
    char part[13], *end;
    unsigned char length, result;
    fs_select(directory_cluster);
    strcpy(resolved, cwd);
    if (*path && path[1] == ':') {
        if (upper(*path) != DRIVE) return FS_DRIVE;
        path += 2;
    }
    if (separator(*path)) {
        fs_select(0);
        strcpy(resolved, "\\");
        while (separator(*path)) ++path;
    }
    if (leaf) *leaf = 0;
    while (*path) {
        length = 0;
        while (*path && !separator(*path)) {
            if (length == sizeof(part) - 1) return FS_PATH;
            part[length++] = upper(*path++);
        }
        part[length] = 0;
        if (parent && !*path) {
            strcpy(leaf, part);
            return FS_OK;
        }
        result = fs_chdir(part);
        if (result) return result == FS_IO ? result : FS_PATH;
        if (!strcmp(part, "..")) {
            end = strrchr(resolved, '\\');
            end[end == resolved ? 1 : 0] = 0;
        } else if (strcmp(part, ".")) {
            length = strlen(resolved);
            if (length + strlen(part) + (length != 1) > PATH_MAX) return FS_PATH;
            if (length != 1) resolved[length++] = '\\';
            strcpy(resolved + length, part);
        }
        while (separator(*path)) ++path;
    }
    return FS_OK;
}

unsigned char lookup(const char *path, struct file_entry *entry)
{
    char leaf[13];
    unsigned char result = resolve(path, 1, leaf);
    if (!result) result = fs_name(leaf, key);
    return result ? result : fs_find(key, entry);
}

unsigned char make_pattern(const char *text)
{
    unsigned char pos = 0, end = 8;
    memset(pattern, ' ', 11);
    if (!*text || !strcmp(text, "*")) text = "*.*";
    while (*text) {
        if (*text == '.' && end == 8) {
            pos = 8;
            end = 11;
        } else if (*text == '*') {
            while (pos < end) pattern[pos++] = '?';
            if (text[1] && text[1] != '.') return FS_SYNTAX;
        } else {
            if (pos == end || *text == '.') return FS_SYNTAX;
            pattern[pos++] = *text;
        }
        ++text;
    }
    return FS_OK;
}

unsigned char matches(const unsigned char *name)
{
    unsigned char i;
    for (i = 0; i < 11; ++i) {
        if (pattern[i] != '?' && pattern[i] != name[i]) return 0;
    }
    return 1;
}

unsigned char show_label(void)
{
    unsigned char name[11], count = 11, i, result = fs_label(name);
    if (result == FS_NOT_FOUND) {
        message(MSG_NO_LABEL);
        return FS_OK;
    }
    if (result) return result;
    while (count && name[count - 1] == ' ') --count;
    message(MSG_LABEL);
    for (i = 0; i < count; ++i) put(name[i]);
    newline();
    return FS_OK;
}

#pragma code-name(push, "EDITOR")
unsigned char show_free(void)
{
    unsigned clusters;
    unsigned char result = fs_free(&clusters);
    if (!result) {
        number((unsigned long)clusters * SECTOR_BYTES, ROMDISK?15:20);
        message(ROMDISK?MSG_ROMFREE:MSG_FREE);
    }
    return result;
}

#pragma code-name(pop)
extern unsigned char copy_delete(char*,unsigned char);

extern unsigned char walk_cmd(char *text, unsigned char tree);
extern unsigned char extra_cmd(char *cmd,char *text);
static unsigned char transfer(unsigned char copy)
{
    unsigned cluster = source.first, next, count, i, tail = 0;
    unsigned long left = source.size;
    unsigned char result, ended = 1;
    if (left > 1474560UL) return FS_INVALID;
    while (left) {
        result = fs_read(cluster, &next);
        if (result) return result;
        count = left >= SECTOR_BYTES ? SECTOR_BYTES : (unsigned)left;
        if (copy) {
            result = fs_append(&dest, &tail, count);
            if (result) return result;
        } else {
            static unsigned char text[SECTOR_BYTES];
            memcpy(text, sector, count);
            for (i = 0; i < count; ++i) {
                unsigned char ch = text[i];
                if (ch == 26) goto text_end;
                if (ch == '\n' || (ch >= ' ' && ch != 127)) {
                    put(ch);
                    ended = ch == '\r' || ch == '\n';
                } else if (ch == '\r') {
                    if (!redirecting) console_putc(ch);
                    ended = 1;
                } else if (ch == '\t') { print("    "); ended = 0; }
            }
        }
        left -= count;
        cluster = next;
    }
text_end:
    if (!copy && !ended) newline();
    return FS_OK;
}

unsigned char finish_write(unsigned char result, unsigned old, unsigned char created)
{
    (void)created;
    if (!result) result = fs_commit(&dest);
    if (!result) result = fs_release(old);
    return fs_finish(result);
}

/* EDIT owns the COM window until it returns. Keep the old chain until commit. */
#pragma code-name(push,"LOW")
#pragma rodata-name(push,"LOW")
#define doc ((unsigned char *)0xe000)
static unsigned char edit_file(const char *name)
{
    unsigned len=0, pos=0, end, n, next, cluster, old=0, tail=0;
    unsigned char rc, op, fresh, input[LINE_MAX+1];
    if (batch_active || redirecting || !*name) return FS_SYNTAX;
    rc=lookup(name,&dest);
    fresh=rc==FS_NOT_FOUND;
    if (!fresh) {
        if (rc) return rc;
        if (dest.attr & 0x17) return FS_PROTECTED;
        if (dest.size>1024) return FS_FULL;
        old=cluster=dest.first;
        while(len<dest.size) {
            rc=fs_read(cluster,&next);
            if(rc) return rc;
            n=(unsigned)dest.size-len;
            if(n>512) n=512;
            memcpy(doc+len,sector,n);
            len+=n; cluster=next;
        }
    }
    print("EDIT .l .t .n .i .r .d .s .q\n");
    for (;;) {
        end=pos;
        while(end<len && doc[end++]!='\n') {}
        put('>');
        rc=read_line((char *)input);
        if(rc==3) return FS_OK;
        op=input[0]=='.' && input[1] && !input[2] ? upper(input[1]):0;
        if(op=='Q') return FS_OK;
        if(op=='S' || rc==26) break;
        if(op=='T') {pos=0;continue;}
        if(op=='N') {pos=end;continue;}
        if(op=='L') {
            for(n=0;n<len;n++) {if(n==pos) put('>');put(doc[n]);}
            newline();continue;
        }
        if(op=='I'||op=='R') {
            put('+'); if(read_line((char *)input)!=13) continue;
        } else if(op && op!='D') {put('?');continue;}
        if(op!='R' && op!='D') end=pos;
        n=op=='D'?0:strlen((char *)input)+2;
        if(len-(end-pos)+n>1024){message(MSG_ERR4);continue;}
        memmove(doc+pos+n,doc+end,len-end);
        len=len-(end-pos)+n;
        if(n){memcpy(doc+pos,input,n-2);pos+=n;doc[pos-2]='\r';doc[pos-1]='\n';}
    }
    if(fresh){rc=fs_create(key,&dest);if(rc)return rc;}
    dest.first=0;dest.size=0;
    for(pos=0;pos<len;pos+=512){
        n=len-pos;if(n>512)n=512;
        memcpy(sector,doc+pos,n);
        rc=fs_append(&dest,&tail,n);
        if(rc)return finish_write(rc,old,fresh);
    }
    return finish_write(0,old,fresh);
}
#pragma rodata-name(pop)
#pragma code-name(pop)

static unsigned char copy_file(const char *to, unsigned char overwrite, unsigned char con, unsigned char *copied)
{
    char leaf[13], input[LINE_MAX + 1];
    unsigned old = 0, tail = 0, length;
    unsigned char created = 0;
    unsigned char result, ch;
    result = resolve(to, 0, 0);
    if (!result) {
        if (con) return FS_SYNTAX;
        memcpy(key, source.name, 11);
    } else {
        result = resolve(to, 1, leaf);
        if (!result) result = fs_name(leaf, key);
        if (result) return result;
    }
    result = fs_find(key, &dest);
    if (result == FS_NOT_FOUND) {
        result = fs_create(key, &dest);
        created = 1;
    } else if (!result) {
        if ((dest.attr & 0x11) || (!con && source.lba == dest.lba && source.slot == dest.slot)) return FS_PROTECTED;
        if (!overwrite && !batch_active) {
            message(MSG_OVERWRITE);
            ch = upper(console_getc()); console_putc(ch); newline();
            if (ch != 'Y') return FS_OK;
        }
        old = dest.first;
        dest.first = 0;
        dest.size = 0;
    }
    if (result) return result;
    if (con) {
        unsigned char *text = output;
        unsigned used = 0;
        do {
            ch = read_line(input);
            if (ch == 3) return finish_write(FS_SYNTAX, old, created);
            if (ch != 26) {
                length = strlen(input);
                if (used + length + 2 > SECTOR_BYTES) return finish_write(FS_FULL, old, created);
                memcpy(text + used, input, length);
                used += length;
                text[used++] = '\r'; text[used++] = '\n';
            }
        } while (ch != 26);
        if (used) {
            memcpy(sector, text, used);
            result = fs_append(&dest, &tail, used);
        }
    } else result = transfer(1);
    result = finish_write(result, old, created);
    if (!result) *copied = 1;
    return result;
}

static unsigned char same(const char *a, const char *b)
{
    while (*a && upper(*a) == upper(*b)) { ++a; ++b; }
    return upper(*a) == upper(*b);
}


static unsigned char delete_one(unsigned char ask)
{
    unsigned char ch;
    if(ask){
        display_lower=0;name_out(source.name);print(" (Y/N)? ");disk_idle();
        ch=upper(console_getc());put(ch);newline();
        if(ch==3||ch==27)return FS_SYNTAX;
        if(ch!='Y')return FS_OK;
    }
    return fs_delete(&source);
}
unsigned char file_set(const char *from, const char *to, unsigned char overwrite)
{
    char leaf[13];
    unsigned slot, folder, count = 0;
    unsigned char result, copied, con = same(from, "CON"), matched = 0;
    if (!strchr(from, '*') && !strchr(from, '?')) {
        if (!con) {
            result = lookup(from, &source);
            if (result) return result;
            if (source.attr & FILE_DIRECTORY) return FS_PATH;
        }
        if (!to) return con ? FS_INVALID : delete_one(overwrite);
        copied = 0;
        result = copy_file(to, overwrite, con, &copied);
        if (result) return result;
        count = copied;
    } else {
        if (to && resolve(to, 0, 0)) return FS_PATH;
        result = resolve(from, 1, leaf);
        if (!result) result = make_pattern(leaf);
        if (result) return result;
        folder = fs_directory();
        if (!to && !overwrite && (!strcmp(leaf, "*") || !strcmp(leaf, "*.*"))) {
            message(MSG_DELETE);
            copied = upper(console_getc()); console_putc(copied); newline();
            if (copied != 'Y') return FS_OK;
        }
        for (slot = 0; slot < 45568u; ++slot) {
            fs_select(folder);
            result = fs_entry(slot, &source);
            if (result == FS_NOT_FOUND) break;
            if (result) return result;
            if ((source.attr & 0x1e) || !matches(source.name)) continue;
            matched = 1;
            copied = 0;
            result = to ? copy_file(to, overwrite, 0, &copied) : fs_finish(delete_one(overwrite));
            if (result) return result;
            count += copied;
        }
        if (!matched) return FS_NOT_FOUND;
    }
    if (to) { number(count, 0); message(MSG_COPIED); }
    return FS_OK;
}

extern unsigned char __fastcall__ stage_program(const struct file_entry *file);
extern unsigned char run_banked(void);
#define APP_KIND (*(unsigned char*)0x6dfe)
static unsigned char run_file(const char *path, unsigned char native_exe, char *args)
{
    unsigned char result = lookup(path, &source);
    if (result) return result;
    if (memcmp(source.name+8,native_exe?"EXE":"COM",3))return FS_INVALID;
    APP_KIND=native_exe;
    result=stage_program(&source);
    if(result)return result;
    if(CARTRIDGE && *(unsigned char*)0x6dfb==1){
        ROMDISK=0;
        if((result=fs_mount())!=0)return result;
    }
    disk_idle();
    ime_detach();
    if(APP_KIND==1)launch_exe();
    if(APP_KIND==2){
        fs_select(directory_cluster);
        strcpy((char*)0xe280,skip(args));
        result=run_banked();
        disk_idle();
        return result<=FS_SYNTAX ? result : FS_INVALID;
    }
    run_program();
    return FS_OK;
}

static void report(unsigned char result)
{
    if (result) { message(result); newline(); }
}

static void rewind_batch(void)
{
    batch_left = batch_size;
    batch_next = batch_first;
    batch_index = SECTOR_BYTES;
    batch_end = 0;
}

static unsigned char batch_read(void)
{
    unsigned char ch, count = 0, result;
    while (batch_left && !batch_end) {
        if (batch_index == SECTOR_BYTES) {
            result = fs_read(batch_next, &batch_next);
            if (result) return result;
            memcpy(batch, sector, SECTOR_BYTES);
            batch_index = 0;
        }
        ch = batch[batch_index++];
        --batch_left;
        if (ch == 26) { batch_end = 1; break; }
        if (ch == '\r' || ch == '\n') break;
        if (count == LINE_MAX) return FS_SYNTAX;
        batch_line[count++] = ch;
    }
    batch_line[count] = 0;
    return FS_OK;
}

static unsigned char expand_args(void)
{
    unsigned char used = 0;
    const char *p = batch_line, *arg;
    while (*p) {
        if (*p == '%' && p[1] >= '0' && p[1] <= '9') {
            arg = batch_args[p[1] - '0'];
            while (*arg) {
                if (used == LINE_MAX) return FS_SYNTAX;
                expanded[used++] = *arg++;
            }
            p += 2;
        } else {
            if (used == LINE_MAX) return FS_SYNTAX;
            if (*p == '%' && p[1] == '%') ++p;
            expanded[used++] = *p++;
        }
    }
    expanded[used] = 0;
    return FS_OK;
}

static unsigned char batch_command(char *text)
{
    char *name, *argument, *tail;
    unsigned char result, invert;
    char original[LINE_MAX + 1];
    for (;;) {
        strcpy(original, text);
        name = token(&text);
        if (same(name, "EXIT")) {
            if (*skip(text)) return FS_SYNTAX;
            batch_end = 1;
            return FS_OK;
        }
        if (same(name, "GOTO")) {
            argument = token(&text);
            if (*argument == ':') ++argument;
            if (!*argument || *skip(text)) return FS_SYNTAX;
            rewind_batch();
            while (batch_left && !batch_end) {
                result = batch_read();
                if (result) return result;
                tail = skip(batch_line);
                if (*tail != ':') continue;
                ++tail;
                if (same(token(&tail), argument)) return FS_OK;
            }
            return FS_NOT_FOUND;
        }
        if (!same(name, "IF")) return command(original);
        argument = token(&text);
        invert = same(argument, "NOT");
        if (invert) argument = token(&text);
        if (!same(argument, "EXIST")) return FS_SYNTAX;
        argument = token(&text);
        if (!*argument || !*skip(text)) return FS_SYNTAX;
        result = lookup(argument, &source);
        if (result && result != FS_NOT_FOUND && result != FS_PATH) return result;
        if ((!result) == invert) return FS_OK;
    }
}

static unsigned char run_batch(const char *path, char *args)
{
    unsigned char result, index, quiet;
    char *text;
    if (batch_active || redirecting) return FS_SYNTAX;
    result = lookup(path, &source);
    if (result) return result;
    if ((source.attr & FILE_DIRECTORY) || source.size > 1474560UL) return FS_INVALID;
    if (strlen(path) > LINE_MAX) return FS_SYNTAX;
    strcpy(batch_name, path);
    batch_args[0] = batch_name;
    for (index = 1; index < 10; ++index) batch_args[index] = args ? token(&args) : "";
    batch_first = source.first;
    batch_size = source.size;
    rewind_batch();
    batch_active = 1;
    result = FS_OK;
    while (batch_left && !batch_end) {
        result = batch_read();
        if (!result) result = expand_args();
        if (result) break;
        text = skip(expanded);
        if (!*text || *text == ':') continue;
        if (console_break()) break;
        quiet = *text == '@';
        text += quiet;
        if (batch_echo && !quiet) { show_prompt(); print(text); newline(); }
        report(batch_command(text));
        fs_select(directory_cluster);
    }
    batch_active = 0;
    return result;
}

static unsigned char external(char *name, char *args)
{
    char path[LINE_MAX + 5], *suffix, *leaf;
    unsigned char result;
    leaf = name + strlen(name);
    while (leaf > name && !separator(leaf[-1]) && leaf[-1] != ':') --leaf;
    suffix = strrchr(leaf, '.');
    if (suffix) {
        if (!strcmp(suffix, ".BAT")) return run_batch(name, args);
        if (!strcmp(suffix, ".COM")) return run_file(name, 0,args);
        if (!strcmp(suffix, ".EXE") && !*skip(args)) return run_file(name, 1,args);
        return FS_NOT_FOUND;
    }
    strcpy(path, name);
    strcat(path, ".COM");
    result = run_file(path, 0,args);
    if (result != FS_NOT_FOUND) return result;
    if (!*skip(args)) {
        strcpy(path + strlen(name), ".EXE");
        result = run_file(path, 1,args);
        if (result != FS_NOT_FOUND) return result;
    }
    strcpy(path + strlen(name), ".BAT");
    return run_batch(path, args);
}

static unsigned char execute(char *text)
{
    char *cmd = token(&text), *p, *first, *second;
    char leaf[13], arguments[LINE_MAX + 1];
    unsigned char result;
    if (!*cmd) return FS_OK;
    for (p = cmd; *p; ++p) *p = upper(*p);
    result=extra_cmd(cmd,text);
    if(result==254||result==253){
        ROMDISK=1;
        *(unsigned char*)0x6dfb=result==253?1:0xa5;
        result=fs_mount();
        if(!result)result=run_file(cmd[0]=='F'?"\\FORMAT.COM":cmd[0]=='D'?"\\DISKCOPY.COM":cmd[0]=='H'?"\\HEX.COM":"\\EDIT.COM",0,text);
        ROMDISK=0;
        *(unsigned char*)0x6dfb=0;
        return result;
    }
    if(result!=255)return result;
    if (!strcmp(cmd, "CD..") || !strcmp(cmd, "CD\\")) {
        text = cmd + 2;
        cmd = "CD";
    }
    if (!strcmp(cmd, "HELP") || !strcmp(cmd, "?")) {
        message(MSG_HELP);
        return FS_OK;
    }
    if (!strcmp(cmd, "REM")) return FS_OK;
    if (!strcmp(cmd, "ECHO.") || !strcmp(cmd, "ECHO")) {
        p = skip(text);
        if (cmd[4] == '.') newline();
        else if (!strcmp(p, "OFF") || !strcmp(p, "off")) batch_echo = 0;
        else if (!strcmp(p, "ON") || !strcmp(p, "on")) batch_echo = 1;
        else if (*p) { print(p); newline(); }
        else message(batch_echo ? MSG_ON : MSG_OFF);
        return FS_OK;
    }
    if (!strcmp(cmd, "PROMPT")) {
        p = skip(text);
        if (strlen(p) >= sizeof(prompt)) return FS_SYNTAX;
        strcpy(prompt, *p ? p : "$P$G");
        return FS_OK;
    }
    if (!strcmp(cmd, "CLS")) { console_clear(); return FS_OK; }
    if (!strcmp(cmd, "VER")) { message(MSG_VER); return FS_OK; }
    if (!strcmp(cmd, "PAUSE")) { message(MSG_PAUSE); disk_idle(); console_getc(); newline(); return FS_OK; }
    fs_select(directory_cluster);
    result = fs_mount();
    if (result) return result;
    if (fs_disk_changed()) {
        directory_cluster = 0;
        strcpy(cwd, "\\");
    }

    if (!strcmp(cmd,"TREE")) return walk_cmd(text,1);
    if (!strcmp(cmd,"ATTRIB")) return walk_cmd(text,0);
    strcpy(arguments, text);
    first = token(&text);
    second = token(&text);
    if (!strcmp(cmd, "CD") || !strcmp(cmd, "CHDIR")) {
        if (*second) return FS_SYNTAX;
        if (!*first) { print(ROMDISK?"C:":"A:"); print(cwd); newline(); return FS_OK; }
        result = resolve(first, 0, 0);
        if (!result) { directory_cluster = fs_directory(); strcpy(cwd, resolved); }
        return result;
    }


    if (fs_readonly && !ROMDISK && strcmp(cmd,"TYPE")) return FS_PROTECTED;
    if (!strcmp(cmd,"LEDIT")) return *second ? FS_SYNTAX : edit_file(first);
    if (!strcmp(cmd,"EDIT")) return *second ? FS_SYNTAX : run_file("\\EDIT.COM",0,first);
    if (!strcmp(cmd,"EXIT")) return *first ? FS_SYNTAX : FS_PROTECTED;
    if (!strcmp(cmd,"BBGCDOS") && !*first) return run_file("\\YXCDOS.EXE",1,arguments);
    if (!strcmp(cmd,"COPY")||!strcmp(cmd,"DEL")||!strcmp(cmd,"ERASE"))
        return copy_delete(arguments,cmd[0]=='C');
    if (!strcmp(cmd, "REN") || !strcmp(cmd, "RENAME")) {
        if (!*first || !*second || *skip(text)) return FS_SYNTAX;
        result = lookup(first, &source);
        if (!result) result = fs_name(second, key);
        return result ? result : fs_rename(&source, key);
    }
    if (!strcmp(cmd, "MD") || !strcmp(cmd, "MKDIR")) {
        if (*second) return FS_SYNTAX;
        result = resolve(first, 1, leaf);
        if (!result) result = fs_name(leaf, key);
        return result ? result : fs_mkdir(key);
    }
    if (!strcmp(cmd, "TYPE") ||
        !strcmp(cmd, "RD") || !strcmp(cmd, "RMDIR")) {
        if (*second) return FS_SYNTAX;
        result = lookup(first, &source);
        if (result) return result;
        if (cmd[0] == 'R') {
            if (source.first == directory_cluster) return FS_PROTECTED;
            return fs_rmdir(&source);
        }
        return (source.attr & FILE_DIRECTORY) ? FS_PATH : transfer(0);
    }
    if (!strcmp(cmd, "RUN")) {
        if (!*first) return FS_SYNTAX;
        for (p = first; *p; ++p) *p = upper(*p);
        p=arguments;token(&p);return external(first,p);
    }
    result = external(cmd, arguments);
    if (result != FS_NOT_FOUND) return result;
    message(MSG_BAD);
    return FS_OK;
}

static unsigned char command_inner(char *text)
{
    char *mark = strchr(text, '>'), *path, *word, *rest;
    unsigned char append, result, created = 0;
    unsigned old = 0, cluster, next, count;
    unsigned long left;
    if (!mark) return execute(text);
    append = mark[1] == '>';
    *mark = 0;
    rest = mark + 1 + append;
    path = token(&rest);
    if (!*path || *skip(rest) || strchr(path, '>')) return FS_SYNTAX;
    word = skip(text);
    rest = word;
    while (*rest && *rest != ' ' && *rest != '\t') ++rest;
    {
        char end = *rest;
        *rest = 0;
        result = same(word, "ECHO") || same(word, "ECHO.") || same(word, "DIR") ||
                 same(word, "TYPE") || same(word, "DATE") || same(word, "TIME") || same(word, "VER") || same(word, "VOL") || same(word, "FREE");
        *rest = end;
    }
    if (!result) return FS_SYNTAX;
    fs_select(directory_cluster);
    result = fs_mount();
    if (result) return result;
    if (fs_readonly) return FS_PROTECTED;
    if (fs_directory() != directory_cluster) { directory_cluster = 0; strcpy(cwd, "\\"); }
    result = lookup(path, &output_file);
    if (result == FS_NOT_FOUND) {
        result = fs_create(key, &output_file);
        created = !result;
    }
    if (result) return result;
    if (output_file.attr & 0x11) return FS_PROTECTED;
    if (upper(word[0]) == 'T') {
        char input[LINE_MAX + 1];
        strcpy(input, skip(rest));
        path = input;
        result = lookup(token(&path), &source);
        if (!result && source.lba == output_file.lba && source.slot == output_file.slot) return FS_PROTECTED;
    }
    old = output_file.first;
    left = append ? output_file.size : 0;
    cluster = old;
    output_file.first = 0;
    output_file.size = 0;
    output_tail = output_used = output_error = 0;
    while (left && !output_error) {
        output_error = fs_read(cluster, &next);
        if (output_error) break;
        count = left < SECTOR_BYTES ? (unsigned)left : SECTOR_BYTES;
        if (count == SECTOR_BYTES) output_error = fs_append(&output_file, &output_tail, count);
        else { memcpy(output, sector, count); output_used = count; }
        left -= count;
        cluster = next;
    }
    result = output_error;
    if (!result) {
        redirecting = 1;
        result = execute(text);
        redirecting = 0;
        flush_output();
        if (!result) result = output_error;
    }
    dest = output_file;
    return finish_write(result, old, created);
}

static unsigned char command(char *text)
{
    return fs_finish(command_inner(text));
}

extern unsigned char start_chinese(void);
extern void chinese_title(void);
void enable_chinese(void)
{
    unsigned char status;
    message(MSG_LOADING);
    status = start_chinese();
    if (status) report(status);
    else chinese_title();
}

extern void welcome_logo(void);
extern const char welcome_keys[];
void shell(void)
{
    console_init();
    recall(line,1);
    fs_clock(3);
    welcome_logo();
    print("   ------- " VERSION " -------\n\n");
    print(welcome_keys);
    if (!fs_mount()) {
        unsigned char result;
        result = run_batch("\\AUTOEXEC.BAT", 0);
        if (result != FS_NOT_FOUND) report(result);
    }
    shell_prompt_loop();
}

/* 外部程序（如常驻输入法）挂完钩子后从这里回到 A:\> 提示符：
   不重跑 console_init，不再打印版本头，直接进提示符循环。 */
void shell_prompt_loop(void)
{
    for (;;) {
        show_prompt();
        disk_idle();
        if (read_line(line) != 3) report(command(line));
        fs_select(directory_cluster);
    }
}