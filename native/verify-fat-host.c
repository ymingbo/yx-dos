#include "fs.c"
unsigned char sector[512];
static unsigned char medium[1474560],pages[32][512];
static int writes,fail,reads,failread,locked;
unsigned char disk_read(unsigned lba){if(lba>=2880||++reads==failread)return 1;memcpy(sector,medium+lba*512,512);return 0;}
unsigned char disk_write(unsigned lba){if(lba>=2880||++writes==fail||locked)return 1;memcpy(medium+lba*512,sector,512);return 0;}
void disk_idle(void){} unsigned char ram_probe(void){return 0;}
void store_page(unsigned i){memcpy(pages[i-JOURNAL],sector,512);} void fetch_page(unsigned i){memcpy(sector,pages[i-JOURNAL],512);} void read_bitmap(unsigned i){}
int mount_image(const unsigned char *p){memcpy(medium,p,sizeof medium);writes=fail=reads=failread=locked=0;fs_clock(3);fs_select(0);return fs_mount();}
void snapshot(unsigned char *p){memcpy(p,medium,sizeof medium);}
int written(void){return writes;}
int readcount(void){return reads;}
int free_bytes(void){unsigned n;return fs_free(&n)?-1:n*512;}
int read_file(const unsigned char *name,unsigned char *out){struct file_entry e;unsigned cl,off=0;if(fs_find(name,&e))return -1;cl=e.first;while(off<e.size){if(fs_read(cl,&cl))return -2;memcpy(out+off,sector,512);off+=512;}return e.size;}
int write_test(const unsigned char *name,const unsigned char *buf,unsigned n,int stop,int fr){
 struct file_entry e;unsigned old=0,tail=0,k;unsigned char rc;
 writes=reads=0;fail=stop;failread=fr;locked=stop<0;
 rc=fs_find(name,&e);if(rc==FS_NOT_FOUND)rc=fs_create(name,&e);else if(!rc)old=e.first;
 if(!rc){e.first=0;e.size=0;while(n){k=n>512?512:n;memcpy(sector,buf,k);rc=fs_append(&e,&tail,k);if(rc)break;n-=k;buf+=k;}}
 if(!rc)rc=fs_commit(&e);if(!rc)rc=fs_release(old);return fs_finish(rc);
}
int remove_test(const unsigned char *name){struct file_entry e;int rc=fs_find(name,&e);return fs_finish(rc?rc:fs_delete(&e));}
int directory_test(void){unsigned char dir[]="WORK       ",key[]="T00     TXT";struct file_entry e;int i;
 if(fs_finish(fs_mkdir(dir))||fs_chdir("WORK"))return 1;
 for(i=0;i<70;i++){key[1]='0'+i/10;key[2]='0'+i%10;if(fs_finish(fs_create(key,&e)))return 2;}
 for(i=0;i<70;i++){key[1]='0'+i/10;key[2]='0'+i%10;if(i==69){fs_select(0);if(fs_find(dir,&e)||fs_finish(fs_rmdir(&e))!=FS_NOT_EMPTY||fs_chdir("WORK"))return 3;}
 if(remove_test(key))return 4;}
 fs_select(0);if(fs_find(dir,&e)||fs_finish(fs_rmdir(&e)))return 5;return 0;}