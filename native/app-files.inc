/* YX16 bank 29. Use sector staging even for legacy executables so a bad
   chain never overwrites the resident kernel, EDIT or the NMI vectors. */
#define APP_PAGE 896u
#define IO_BUF ((unsigned char*)0xe000)
#define APP_NAME ((char*)0xe200)
#define APP_COUNT (*(unsigned*)0xe210)
#define APP_POS (*(unsigned long*)0xe212)
#define APP_SIZE (*(unsigned long*)0xe216)
#define APP_KIND (*(unsigned char*)0x6dfe)
#pragma bss-name(push,"FSWORK")
static struct file_entry app_file;
static unsigned app_old, app_tail, app_cluster, app_index;
static unsigned long app_pos;
static unsigned char app_mode, app_partial, page_hand, known;
static unsigned cursor[128], clean[6];
#pragma bss-name(pop)

unsigned char __fastcall__ stage_program(const struct file_entry *f)
{
    unsigned cl=f->first, left=(unsigned)f->size, page=0, n;
    unsigned char rc;
    if((f->attr&16)||f->size<5||f->size>16384UL)return FS_INVALID;
    app_mode=0;
    while(left){
        rc=fs_read(cl,&cl);
        if(rc)return rc;
        if(!page){
            if(!memcmp(sector,"YX65",4)){
                if(left>1024)return FS_INVALID;
                APP_KIND=0;
            }else if(!APP_KIND && !memcmp(sector,"YX16",4))APP_KIND=2;
            else if(!APP_KIND||left>8192||!memcmp(sector,"MZ",2)||!memcmp(sector,"ZM",2))return FS_INVALID;
        }
        n=left<512?left:512;
        if(n<512)memset(sector+n,0,512-n);
        store_page(APP_PAGE+page++);
        sector_lba_valid=0;
        left-=n;
    }
    if(!APP_KIND){
        for(n=0;n<page;n++){
            fetch_page(APP_PAGE+n);
            memcpy(IO_BUF+n*512u,sector,512);
        }
    }else if(page<32){
        memset(sector,0,512);
        while(page<32)store_page(APP_PAGE+page++);
    }
    return FS_OK;
}

static unsigned char app_end(unsigned char rc)
{
    app_mode=0;
    return fs_finish(rc);
}

/* One stream, absolute byte seek for readers. Publish replacement on CLOSE. */
unsigned char __fastcall__ app_file_call(unsigned char op)
{
    unsigned char key[11],rc;
    unsigned index,offset,n,done=0;
    /* BBGRUN may borrow journal RAM only during a read-only open.
       No page crosses the program bank boundary via a raw pointer. */
    if(op==16 || op==17){
        if(app_mode!=1 || APP_COUNT>=24)return FS_SYNTAX;
        sector_lba_valid=0;
        if(op==16){memcpy(sector,IO_BUF,512);store_page(JOURNAL+APP_COUNT);}
        else {fetch_page(JOURNAL+APP_COUNT);memcpy(IO_BUF,sector,512);}
        return FS_OK;
    }
    if(op==18){ /* raw root slot, without changing the CMD file cursor */
        if(app_mode!=1)return FS_SYNTAX;
        if(APP_COUNT>=ROOT_SLOTS)return FS_NOT_FOUND;
        if(disk_load(ROOT_LBA+(APP_COUNT>>4)))return FS_IO;
        memcpy(IO_BUF,dir_ptr(APP_COUNT),32);
        return IO_BUF[0]?FS_OK:FS_NOT_FOUND;
    }
    if(op==15){
        if(app_mode)return FS_SYNTAX;
        rc=fs_mount();if(!rc)fs_select(0);return rc;
    }
    if(op==11){
        if(app_mode==2){rc=app_end(FS_SYNTAX);return rc==FS_SYNTAX?FS_OK:rc;}
        app_mode=0;return FS_OK;
    }
    if(op==5||op==8){
        if(app_mode)return FS_SYNTAX;
        if(!memchr(APP_NAME,0,13))return FS_INVALID;
        if(fs_name(APP_NAME,key))return FS_INVALID;
        rc=fs_find(key,&app_file);
        if(op==8 && rc==FS_NOT_FOUND)rc=fs_create(key,&app_file);
        if(rc)return app_end(rc);
        if(app_file.attr & (op==8?0x17:0x10))return FS_PROTECTED;
        known=page_hand=0;memset(clean,255,sizeof(clean));
        app_index=app_tail=app_partial=0;
        app_old=app_cluster=app_file.first;
        if(op==8){app_file.first=0;app_file.size=0;}
        APP_SIZE=app_file.size;
        APP_POS=app_pos=0;
        app_mode=op==5?1:2;
        return FS_OK;
    }
    if(!app_mode)return FS_SYNTAX;
    if(op==10){
        rc=0;
        if(app_mode==2){rc=fs_commit(&app_file);if(!rc)rc=fs_release(app_old);}
        return app_end(rc);
    }
    if(op==9 && app_mode==2){
        n=APP_COUNT;
        if(n>512||!n||app_partial)return app_end(FS_SYNTAX);
        memcpy(sector,IO_BUF,n);
        rc=fs_append(&app_file,&app_tail,n);
        if(rc)return app_end(rc);
        app_partial=n<512;
        APP_SIZE=APP_POS=app_file.size;
        return FS_OK;
    }
    if(app_mode!=1)return FS_SYNTAX;
    if(op==6){
        if(APP_POS>app_file.size){APP_POS=app_pos;return FS_INVALID;}
        app_pos=APP_POS;
        return FS_OK;
    }
    if((op!=7&&op!=19)||APP_COUNT>512)return FS_SYNTAX;
    n=APP_COUNT;
    if(app_file.size-app_pos<n)n=(unsigned)(app_file.size-app_pos);
    index=(unsigned)(app_pos>>9);
    offset=(unsigned)app_pos&511;
    /* Only BBGRUN selects aligned, read-only page fetches. */
    if(op==19){
        if(offset||index>=128)return FS_INVALID;
        if(n==512){
            for(rc=0;rc<6;rc++)if(clean[rc]==index){
                sector_lba_valid=0;fetch_page(JOURNAL+24+rc);
                memcpy(IO_BUF,sector,512);done=512;goto complete_read;
            }
        }
    }
    if(index<known){app_index=index;app_cluster=cursor[index];}
    if(index<app_index){app_index=0;app_cluster=app_file.first;}
    while(done<n){
        unsigned next,take;
        rc=fs_read(app_cluster,&next);
        if(rc)return app_end(rc);
        if(app_index<128 && app_index==known)cursor[known++]=app_cluster;
        if(app_index>=index){
            take=n-done;
            if(take>512-offset)take=512-offset;
            memcpy(IO_BUF+done,sector+offset,take);
            done+=take;
            if(take+offset<512)break;
            offset=0;
        }
        app_cluster=next;
        ++app_index;
    }
    if(op==19 && done==512){
        memcpy(sector,IO_BUF,512);sector_lba_valid=0;
        clean[page_hand]=index;store_page(JOURNAL+24+page_hand);
        if(++page_hand==6)page_hand=0;
    }
complete_read:
    APP_COUNT=done;
    app_pos+=done;
    APP_POS=app_pos;
    return FS_OK;
}