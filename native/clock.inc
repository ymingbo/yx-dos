#include "build/epoch.h"
#ifdef __CC65__
#define TICKS ((volatile unsigned char*)0x6dd1)
#define DT ((unsigned char*)0x6dd4)
#else
static unsigned char TICKS[3], DT[6];
#endif
#pragma bss-name(push,"FSWORK")
static unsigned long last_tick;
static unsigned char now_clock[6];
#pragma bss-name(pop)
static unsigned char days(unsigned char month,unsigned char year){
    static const unsigned char n[]={0,31,28,31,30,31,30,31,31,30,31,30,31};
    return n[month]+(month==2 && !(year&3) && year!=120);
}
static unsigned long ticks(void){
    unsigned char h,m,l;
    do{h=TICKS[2];m=TICKS[1];l=TICKS[0];}while(m!=TICKS[1]||h!=TICKS[2]);
    return ((unsigned long)h<<16)|((unsigned)m<<8)|l;
}
static void sync_time(void){
    unsigned long t=ticks(),delta=(t-last_tick)&0xffffffUL;
    last_tick=t;
    while(delta){
        --delta;
        if(++now_clock[5]<60)continue;
        now_clock[5]=0;if(++now_clock[4]<60)continue;
        now_clock[4]=0;if(++now_clock[3]<24)continue;
        now_clock[3]=0;if(++now_clock[1]<=days(now_clock[0],now_clock[2]))continue;
        now_clock[1]=1;if(++now_clock[0]<=12)continue;
        now_clock[0]=1;now_clock[2]=(now_clock[2]+1)&127;
    }
}
unsigned char __fastcall__ fs_clock(unsigned char op){
    unsigned char fields[6];
    memcpy(fields,DT,6);
    if(op==3){
        memset(now_clock,0,6);now_clock[0]=BOOT_MONTH;now_clock[1]=BOOT_DAY;now_clock[2]=BOOT_YEAR;last_tick=ticks();
    }else sync_time();
    if(op==1){
        if(!fields[0]||fields[0]>12||!fields[1]||fields[1]>days(fields[0],fields[2])||fields[2]>127)return FS_SYNTAX;
        memcpy(now_clock,DT,3);
    }else if(op==2){
        if(fields[3]>23||fields[4]>59||fields[5]>59)return FS_SYNTAX;
        memcpy(now_clock+3,DT+3,3);
    }
    memcpy(DT,now_clock,6);return FS_OK;
}
static void stamp(unsigned char *p,unsigned char fresh){
    unsigned date,time;
    sync_time();
    date=((unsigned)now_clock[2]<<9)|((unsigned)now_clock[0]<<5)|now_clock[1];
    time=((unsigned)now_clock[3]<<11)|((unsigned)now_clock[4]<<5)|(now_clock[5]>>1);
    if(fresh){putword(p+14,time);putword(p+16,date);}
    putword(p+18,date);putword(p+22,time);putword(p+24,date);
}