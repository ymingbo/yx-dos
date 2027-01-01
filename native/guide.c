#include <string.h>
#include "fs.h"
#include "build/msgids.h"
extern void put(unsigned char);
#include "build/topics.h"
unsigned char __fastcall__ topic(char *p){
    unsigned char i;const char *s;
    for(s=p;*s;s++) if(*s>='a'&&*s<='z')p[s-p]-=32;
    for(i=0;i<sizeof(keys)/sizeof(*keys);i++){
        if(strcmp(p,keys[i]))continue;
        s=chinese_active?chinese[indices[i]]:english[indices[i]];
        while(*s)put(*s++);
        put(10);return 0;
    }
    return FS_SYNTAX;
}
