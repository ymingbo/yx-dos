#include <string.h>
#include "fs.h"
#include "drive.h"
#include "build/msgids.h"
#define FILE_DIRECTORY 16
#define DT ((unsigned char*)0x6dd4)
extern unsigned char display_lower,redirecting,batch_active;
extern char resolved[64];
extern struct file_entry source;
extern unsigned char resolve(const char*,unsigned char,char*);
extern unsigned char make_pattern(const char*),matches(const unsigned char*),show_free(void),read_line(char*);
extern unsigned char console_getc(void),start_chinese(void);
extern void screen_ascii(void),disk_idle(void),chinese_title(void);
extern void put(unsigned char),message(unsigned char),two_digits(unsigned char),newline(void),name_out(const unsigned char*),number(unsigned long,unsigned char),show_date(unsigned);
static void out(const char *p){while(*p)put(*p++);}
static char up(char c){return c>='a' && c<='z'?c-32:c;}
static char *trim(char *p){while(*p==' '||*p=='\t')++p;return p;}
static char *word(char **p){char *q=trim(*p),*start=q;while(*q && *q!=' '&&*q!='\t')++q;if(*q)*q++=0;*p=q;return start;}
static unsigned char clockcmd(char *p,unsigned char tm){
    char input[80];unsigned v;unsigned char i,n;
    fs_clock(0);
    if(!*p){
        if(!redirecting)out(chinese_active?(tm?"\xb5\xb1\xc7\xb0\xb5\xc4\xca\xb1\xbc\xe4\xca\xc7":"\xb5\xb1\xc7\xb0\xc8\xd5\xc6\xda\xca\xc7"):(tm?"Current time is ":"Current date is "));
        for(i=0;i<3;i++){
            if(i)put(tm?':':'-');
            two_digits(tm?DT[i+3]:i==2?(DT[2]+80)%100:DT[i]);
        }
        newline();if(batch_active||redirecting)return 0;
        out(chinese_active?(tm?"\xca\xe4\xc8\xeb\xd0\xc2\xca\xb1\xbc\xe4\x3a\x20":"\xca\xe4\xc8\xeb\xd0\xc2\xc8\xd5\xc6\xda\x28\xd4\xc2\x2d\xc8\xd5\x2d\xc4\xea\x29\x3a"):(tm?"Enter new time: ":"Enter new date(mm-dd-yy):"));
        if(read_line(input)!=13||!*input)return 0;
        p=input;
    }
    for(i=0;i<3;i++){
        n=0;v=0;
        while(*p>='0'&&*p<='9'){if(++n>4)goto invalid;v=v*10+(*p++-'0');}
        if(!n)goto invalid;
        if(i==2&&!tm){
            if(n==2)v+=v<80?2000:1900;
            if(v<1980||v>2107)goto invalid;
            v-=1980;
        }else if(n>2)goto invalid;
        DT[(tm?3:0)+i]=v;
        if(tm&&i==1&&!*p){DT[5]=0;break;}
        if(i!=2 && *p++!=(tm?':':'-'))goto invalid;
    }
    if(*trim(p))goto invalid;
    if(!fs_clock(tm?2:1))return 0;
invalid:
    out(chinese_active?(tm?"\xce\xde\xd0\xa7\xca\xb1\xbc\xe4":"\xce\xde\xd0\xa7\xc8\xd5\xc6\xda"):(tm?"Invalid time":"Invalid date"));
    newline();return 0;
}
extern unsigned char __fastcall__ help(char *p);
extern unsigned char __fastcall__ font_select(unsigned char mode);

/* Command bank 25 starts its code at $8800. Leave the mapper register
   page alone. Sixteen lines and a draft occupy $8100..$864f. */
#define HIST ((char (*)[80])0x8100)
static unsigned char head,used,back;
unsigned char recall(char *buf,unsigned char key){
    if(key==1){head=used=back=0;return 0;}
    if(!key){
        if(*buf){strcpy(HIST[head],buf);head=(head+1)&15;if(used<16)++used;}
        back=0;return 0;
    }
    if(key==27){back=0;*buf=0;return 0;}
    if(key==0x80){
        if(!back)strcpy(HIST[16],buf);
        if(back<used)++back;
    }else if(back)--back;
    else return strlen(buf);
    strcpy(buf,HIST[back?((head+16-back)&15):16]);
    return strlen(buf);
}

extern unsigned char show_label(void);
static unsigned char dir_cmd(char *text);
/* The other drive is queried at its root. Keep all state in fixed RAM. */
static unsigned char query_drive(char op,char *args){
    extern char cwd[];
    extern unsigned directory_cluster;
    unsigned saved_cluster=directory_cluster;
    char saved_path[64],*p=args;
    unsigned char old=ROMDISK,rc,other=0;
    if(op=='D')while(*p=='/'){while(*p && *p!=' ' && *p!='\t')++p;p=trim(p);}
    if(*p && p[1]==':'){
        char drive=up(*p);
        if(drive!='A' && (drive!='C'||!CARTRIDGE))return FS_DRIVE;
        other=drive!=DRIVE;
        p+=2;
    }
    if(op!='D' && *trim(p))return FS_SYNTAX;
    if(other){
        if(redirecting)return FS_SYNTAX;
        strcpy(saved_path,cwd);
        ROMDISK=!old;
        directory_cluster=0;strcpy(cwd,"\\");
    }
    fs_select(directory_cluster);
    rc=fs_mount();
    if(!rc){
        if(fs_disk_changed()){directory_cluster=0;strcpy(cwd,"\\");}
        if(op=='V')rc=show_label();
        else if(op=='F')rc=show_free();
        else rc=dir_cmd(args);
    }
    if(other){
        ROMDISK=old;
        directory_cluster=saved_cluster;strcpy(cwd,saved_path);
        if(!fs_mount())fs_disk_changed();
        fs_select(saved_cluster);
    }
    return rc;
}
unsigned char extra_cmd(char *cmd,char *text){
    char *p=trim(text),*slash=strchr(cmd,'/');unsigned char rc,mode=0,i_drive;
    extern char cwd[];extern unsigned directory_cluster;
    if(cmd[1]==':' && !cmd[2]) {
        if(*p)return FS_SYNTAX;
        if(*cmd!='A' && (*cmd!='C'||!CARTRIDGE))return FS_DRIVE;
        if(*cmd!=DRIVE){ROMDISK=*cmd=='C';directory_cluster=0;strcpy(cwd,"\\");fs_select(0);}
        return FS_OK;
    }

    if(slash && !strcmp(slash,"/?")){*slash=0;return help(cmd);}
    if(!strcmp(p,"/?"))return help(cmd);
    if(!strcmp(cmd,"DIR")||!strcmp(cmd,"VOL")||!strcmp(cmd,"FREE"))return query_drive(*cmd,p);
    if(CARTRIDGE&&!ROMDISK&&(!strcmp(cmd,"EDIT")||!strcmp(cmd,"HEX")))return 253;
    if(CARTRIDGE && (!strcmp(cmd,"FORMAT")||!strcmp(cmd,"DISKCOPY")||!strcmp(cmd,"FORMAT.COM")||!strcmp(cmd,"DISKCOPY.COM")))return ROMDISK?FS_PROTECTED:254;
    if((!strcmp(cmd,"HELP")||!strcmp(cmd,"?"))&&*p)return help(word(&p));
    if(!strcmp(cmd,"DATE"))return clockcmd(p,0);
    if(!strcmp(cmd,"TIME"))return clockcmd(p,1);
    if(!strcmp(cmd,"EXIT")){if(*p)return FS_SYNTAX;out(chinese_active?"\xc3\xfc\xc1\xee\xbd\xe2\xca\xcd\xb3\xcc\xd0\xf2\xd2\xd1\xb3\xa3\xd7\xa4\xa3\xac\xb2\xbb\xc4\xdc\xcd\xcb\xb3\xf6\x0a":"Resident shell cannot exit\n");return 0;}
    if(!strcmp(cmd,"SCREEN")){
        if(!strcmp(p,"0")){screen_ascii();return 0;}
        if(strcmp(p,"1"))return FS_SYNTAX;
        if(chinese_active)return 0;
    }else{
        if(strncmp(cmd,"BBGCDOS",7)&&strncmp(cmd,"YXCDOS",6))return 255;
        if(slash)*slash=0;
        if(strcmp(cmd,"BBGCDOS")&&strcmp(cmd,"YXCDOS"))return 255;
        if(!*p&&!slash){
            mode=6;
            if(!batch_active && !redirecting){
                if(chinese_active)out("\x0a\xd1\xa1\xd4\xf1\xd6\xd0\xce\xc4\xd7\xd6\xbf\xe2\x0a\x20\x20\x31\x20\x20\xbb\xf9\xb1\xbe\xd7\xd6\xbf\xe2\x20\x20\x59\x58\x43\x44\x4f\x53\x0a\x20\x20\x32\x20\x20\xc8\xab\xc1\xbf\xd7\xd6\xbf\xe2\x20\x20\x59\x58\x43\x44\x4f\x53\x20\x2f\x5a\x34\x0a\xbb\xd8\xb3\xb5\xc4\xac\xc8\xcf\x20\x20\x45\x73\x63\xc8\xa1\xcf\xfb\x20\x20\x3e\x20");else out("\nChinese font cache\n  1  Basic     YXCDOS\n  2  Full      YXCDOS /Z4\nEnter=1  Esc=Cancel  > ");
                disk_idle();
                do{rc=console_getc();if(rc==27||rc==3){newline();return 0;}}
                while(rc!='1' && rc!='2' && rc!=13 && rc!=10);
                if(rc=='2')mode=4;
                put(mode==4?'2':'1');newline();
            }
            goto load_font;
        }
        if(slash){p=slash+1;}else if(*p=='/')p++;else return FS_SYNTAX;
        if(up(*p)=='U'&&!p[1]){screen_ascii();return font_select(5);}
        if(up(*p)!='Z'||p[1]<'1'||p[1]>'4'||p[2])return FS_SYNTAX;
        mode=p[1]-'0';
    }
load_font:
    i_drive=ROMDISK;
    if(CARTRIDGE)ROMDISK=1;
    rc=fs_mount();
    if(!rc && mode)rc=font_select(mode);
    if(rc){ROMDISK=i_drive;return rc;}
    if(mode && chinese_active)screen_ascii();
    if(mode)message(MSG_LOADING);
    rc=start_chinese();ROMDISK=i_drive;if(!rc)chinese_title();return rc;
}


/* One sort key per entry, separate traversal state for the current path. */
struct sortrec { unsigned char bytes[12]; unsigned slot; };
static struct sortrec entries[224];
static unsigned char order[224],depth,positive,negative,group,rev,sortmode,recurse;
static unsigned parent[32],resume[32];
static unsigned char pathlen[32];
static unsigned count;
static unsigned char options(char *p){
    unsigned char op=up(*p++),minus=0,c,b;
    if(*p==':')++p;
    if(op=='A')positive=negative=0;
    else if(op=='O'){group=sortmode=rev=0;if(!*p){group=1;sortmode='N';}}
    else return FS_SYNTAX;
    while(*p){
        c=up(*p++);
        if(c=='-'){if(minus)return FS_SYNTAX;minus=1;continue;}
        if(op=='A'){
            b=c=='D'?16:c=='A'?32:c=='R'?1:c=='H'?2:c=='S'?4:0;
            if(!b)return FS_SYNTAX;
            if(minus)negative|=b;else positive|=b;
        }else if(c=='G')group=minus?2:1;
        else if(strchr("NESD",c)&&!sortmode){sortmode=c;rev=minus;}
        else return FS_SYNTAX;
        minus=0;
    }
    return minus|| (positive&negative)?FS_SYNTAX:0;
}
static void insert_row(unsigned slot){
    unsigned char *k=entries[count].bytes;
    unsigned char n=0,l=0,r=count,mid,i;
    unsigned long v;
    entries[count].slot=slot;
    *k++=group?((source.attr&16)?group==2:group==1):0;
    if(sortmode=='N'){memcpy(k,source.name,11);n=11;}
    if(sortmode=='E'){memcpy(k,source.name+8,3);memcpy(k+3,source.name,8);n=11;}
    if(sortmode=='S'||sortmode=='D'){
        v=sortmode=='S'?source.size:((unsigned long)source.date<<16)|source.time;
        for(i=4;i;){k[--i]=(unsigned char)v;v>>=8;}n=4;
    }
    if(rev)for(i=0;i<n;i++)k[i]^=255;
    while(l<r){
        mid=l+((r-l)>>1);
        if(memcmp(entries[order[mid]].bytes,k-1,n+1)<=0)l=mid+1;else r=mid;
    }
    memmove(order+l+1,order+l,count-l);order[l]=count++;
}
static unsigned char accept(void){return !(source.attr&(8|negative)) && (source.attr&positive)==positive && source.name[0]!='.'&&matches(source.name);}
static unsigned char descend(void){
    unsigned i,slot=0;
    unsigned char rc,n,k;
    for(;;){
        rc=fs_entry(slot++,&source);
        if(rc==FS_NOT_FOUND){
            if(!depth)return FS_NOT_FOUND;
            --depth;resolved[pathlen[depth]]=0;fs_select(parent[depth]);slot=resume[depth];continue;
        }
        if(rc)return rc;
        if((source.attr&24)!=16||source.name[0]=='.'||(source.attr&negative&6))continue;
        if(depth>=32||source.first<2||source.first==fs_directory())return FS_INVALID;
        for(i=0;i<depth;i++)if(parent[i]==source.first)return FS_INVALID;
        n=strlen(resolved);pathlen[depth]=n;
        if(n>1){if(n>=63)return FS_PATH;resolved[n++]='\\';}
        for(k=0;k<11;k++){
            if(source.name[k]==' ')continue;
            if(k==8){if(n>=63)return FS_PATH;resolved[n++]='.';}
            if(n>=63)return FS_PATH;resolved[n++]=source.name[k];
        }
        resolved[n]=0;parent[depth]=fs_directory();resume[depth++]=slot;fs_select(source.first);return 0;
    }
}
static void indent(unsigned char levels){
    while(levels--)out("  ");
}

/* Use the DIR /S stack. Only local buffers and shell RAM cross banks. */
unsigned char walk_cmd(char *text,unsigned char tree){
    char *p,*path=0,leaf[13];
    unsigned slot;
    unsigned char files=0,set=0,clear=0,found=0,rc,b,c,exact;
    display_lower=depth=0;
    negative=tree?6:0;
    recurse=tree;
    while(*(p=word(&text))){
        if(*p=='/'){
            if(!p[1]||p[2])return FS_SYNTAX;
            c=up(p[1]);
            if(tree && c=='F')files=1;
            else if(!tree && c=='S')recurse=1;
            else if(!tree || c!='A')return FS_SYNTAX;
        }else if(!tree && (*p=='+'||*p=='-')){
            if(!p[1]||p[2])return FS_SYNTAX;
            c=up(p[1]);
            b=c=='R'?1:c=='H'?2:c=='S'?4:c=='A'?32:0;
            if(!b)return FS_SYNTAX;
            if(*p=='+')set|=b;else clear|=b;
        }else if(path)return FS_SYNTAX;
        else path=p;
    }
    if(set&clear)return FS_SYNTAX;
    if(!path)path=text;
    rc=resolve(path,!tree,leaf);if(rc)return rc;
    if(tree){out(ROMDISK?"C:":"A:");out(resolved);newline();}
    else{
        if((set||clear)&&!*leaf)return FS_SYNTAX;
        rc=make_pattern(leaf);if(rc)return rc;
    }
    exact=*leaf&&!strchr(leaf,'*')&&!strchr(leaf,'?');
    for(;;){
        if(!tree||files)for(slot=0;slot<45568u;slot++){
            rc=fs_entry(slot,&source);
            if(rc==FS_NOT_FOUND)break;
            if(rc)return rc;
            if((source.attr&8)||source.name[0]=='.')continue;
            if(tree){
                if(source.attr&22)continue;
                indent(depth+1);
            }else{
                if(((source.attr&16)&&!exact)||!matches(source.name))continue;
                found=1;
                if(set||clear){
                    rc=fs_attrib(&source,(source.attr|set)&~clear);
                    if(rc)return rc;
                    continue;
                }
                put(source.attr&1?'R':'-');put(source.attr&4?'S':'-');
                put(source.attr&2?'H':'-');put(source.attr&32?'A':'-');
                out(ROMDISK?" C:":" A:");out(resolved);if(resolved[1])put('\\');
            }
            name_out(source.name);newline();
        }
        if(!recurse)break;
        rc=descend();if(rc==FS_NOT_FOUND)break;if(rc)return rc;
        if(tree){indent(depth-1);out("+-");name_out(source.name);newline();}
    }
    return tree||found?FS_OK:FS_NOT_FOUND;
}
static unsigned char dir_cmd(char *text){
    char *p,*path=0,leaf[13],empty[1];
    unsigned slot,files=0,dirs=0,idx;
    unsigned long bytes=0;
    unsigned char result,lines=0,column=0,j,page=0,wide=0,bare=0,sorted;
    display_lower=depth=positive=group=rev=sortmode=recurse=0;negative=6;
    while(*(p=word(&text))){
        if(*p!='/'){if(path)return FS_SYNTAX;path=p;continue;}
        if(p[1]&&!p[2]&&up(p[1])!='A'&&up(p[1])!='O'){
            switch(up(p[1])){
            case 'P':page=1;break;case 'W':wide=1;break;case 'B':bare=1;break;
            case 'L':display_lower=1;break;case 'S':recurse=1;break;default:return FS_SYNTAX;
            }
        }else if(!p[1]||options(p+1))return FS_SYNTAX;
    }
    empty[0]=0;if(!path)path=empty;
    result=resolve(path,0,0);
    if(!result)leaf[0]=0;else if(result==FS_PATH)result=resolve(path,1,leaf);
    if(result)return result;
    result=make_pattern(leaf);if(result)return result;
    if(!bare){result=show_label();if(result)return result;lines++;}
    sorted=group||sortmode;
    for(;;){
        count=0;
        if(sorted)for(slot=0;slot<45568u;slot++){
            result=fs_entry(slot,&source);if(result==FS_NOT_FOUND)break;if(result)return result;
            if(!accept())continue;
            if(count==224){out("Sort limit 224\n");return FS_FULL;}
            insert_row(slot);
        }
        if(!bare){message(MSG_PATH);out(resolved);newline();lines++;}
        for(idx=0;idx<(sorted?count:45568u);idx++){
            slot=sorted?entries[order[idx]].slot:idx;
            result=fs_entry(slot,&source);if(result==FS_NOT_FOUND)break;if(result)return result;
            if(!sorted&&!accept())continue;
            if(bare&&recurse){out(ROMDISK?"C:":"A:");out(resolved);if(resolved[1])put('\\');}
        if (source.attr & FILE_DIRECTORY) ++dirs;
        else { ++files; bytes += source.size; }
        if (wide && !bare && (source.attr & FILE_DIRECTORY)) put('[');
        if (bare || wide) name_out(source.name);
        if (wide && !bare) {
            if (source.attr & FILE_DIRECTORY) put(']');
            if (!column) {
                unsigned char i, width = (source.attr & FILE_DIRECTORY) ? 2 : 0;
                /* Count display columns, not bytes: a GB2312 pair occupies two
                   cells so a Chinese name lines up the same as an ASCII one. */
                for (i = 0; i < 11; ++i) {
                    if (source.name[i] == ' ') continue;
                    if (source.name[i] >= 0xa1) {
                        width += 2;
                        ++i;             /* the trail byte is part of the same glyph */
                        continue;
                    }
                    width += 1;
                }
                if (source.name[8] != ' ') ++width;
                while (width++ < 15) put(' ');
                column = 1;
                continue;
            }
            column = 0;
        } else if (!bare) {
            for (j = 0; j < 11; ++j) {
                if (j == 8) put(' ');
                put(display_lower && source.name[j]>='A' && source.name[j]<='Z'?source.name[j]+32:source.name[j]);
            }
            if (source.attr & FILE_DIRECTORY) message(MSG_DIR);
            else number(source.size, 10);
            put(' ');
            if (source.date) show_date(source.date);
            else out("--" "-" "--" "-" "--");
        }
        newline();
        if (++lines >= (chinese_active ? 13 : 29) && page && !redirecting) {
            message(MSG_PAUSE);
            disk_idle();
            if (console_getc() == 3) { newline(); return FS_OK; }
            newline();
            lines = 0;
        }
    }

        if(column){newline();column=0;}
        if(!recurse)break;
        result=descend();if(result==FS_NOT_FOUND)break;if(result)return result;
    }
    if(!files&&!dirs)return FS_NOT_FOUND;
    if(bare)return FS_OK;
    number(files,4);message(MSG_FILES);number(bytes,11);message(MSG_BYTES);
    return show_free();
}
extern unsigned char file_set(const char*,const char*,unsigned char),lookup(const char*,struct file_entry*);
extern unsigned char key[11],output[512];
extern struct file_entry dest;
extern unsigned char finish_write(unsigned char,unsigned,unsigned char);
static unsigned char join_files(char *list,char *to,unsigned char overwrite){
    unsigned char rc,created=0;
    unsigned old=0,tail=0,used=0,cl,next,i,n;
    unsigned long left;
    char *p;
    if(!*to)return FS_SYNTAX;
    rc=lookup(to,&dest);
    if(rc==FS_NOT_FOUND){rc=fs_create(key,&dest);created=1;}
    else if(!rc){
        if(dest.attr&0x17)return FS_PROTECTED;
        if(!overwrite&&!batch_active){message(MSG_OVERWRITE);disk_idle();i=up(console_getc());newline();if(i!='Y')return 0;}
        old=dest.first;
    }
    if(rc)return rc;
    dest.first=0;dest.size=0;
    for(;;){
        p=strchr(list,'+');if(p)*p++=0;
        if(!*list)return FS_SYNTAX;
        rc=lookup(list,&source);if(rc)return rc;
        if((source.attr&16)||(source.lba==dest.lba&&source.slot==dest.slot))return FS_PROTECTED;
        left=source.size;cl=source.first;
        if(left>1474560UL)return FS_INVALID;
        while(left){
            rc=fs_read(cl,&next);if(rc)return rc;
            n=left>512?512:(unsigned)left;
            memcpy(entries,sector,n);
            for(i=0;i<n;i++){
                output[used++]=((unsigned char*)entries)[i];
                if(used==512){
                    memcpy(sector,output,512);rc=fs_append(&dest,&tail,512);if(rc)return rc;
                    used=0;
                }
            }
            left-=n;cl=next;
        }
        if(!p)break;
        list=p;
    }
    if(used){memcpy(sector,output,used);rc=fs_append(&dest,&tail,used);if(rc)return rc;}
    rc=finish_write(0,old,created);if(!rc){put('1');message(MSG_COPIED);}return rc;
}
unsigned char copy_delete(char *text,unsigned char copy){
    char *from=0,*to=0,*p,*q,*r;unsigned char flag=0;
    if(copy){
        for(q=r=text;*q;q++){
            if(*q=='+'){while(r>text&&r[-1]==' ')--r;*r++='+';while(q[1]==' ')q++;}
            else *r++=*q;
        }
        *r=0;
    }
    while(*(p=word(&text))){
        if(*p=='/'&&p[1]&&!p[2]&&up(p[1])==(copy?'Y':'P'))flag=1;
        else if(!from)from=p;else if(!to&&copy)to=p;else return FS_SYNTAX;
    }
    if(!from)return FS_SYNTAX;
    if(copy&&strchr(from,'+'))return to?join_files(from,to,flag):FS_SYNTAX;
    if(copy&&!to)to=text;
    return file_set(from,to,flag);
}