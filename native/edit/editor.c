/* YX16 full-screen editor. Offsets always point to a character boundary.
   Preserve CR, LF, CRLF and GB2312 pairs as atomic units. */
#include <string.h>
typedef unsigned char U;
typedef unsigned W;
extern U __fastcall__ sys(U op);
#define IO ((U*)0xe000)
#define NAME ((char*)0xe200)
#define COUNT (*(W*)0xe210)
#define SIZE (*(unsigned long*)0xe216)
#define COL (*(U*)0xe21a)
#define ROW (*(U*)0xe21b)
#define TAIL (*(U*)0xe21c)
#define HEIGHT (*(U*)0xe21d)
#define ARG ((char*)0xe280)
#define CAP 6144
static U doc[CAP+2], cache[30][32], line[33], rows, dirty, over, chinese;
static W len, pos, top, left;
static U newline(W a){return a<len && (doc[a]==13 || doc[a]==10);}
static U unit(W a){
 if(a+1<len && ((doc[a]==13 && doc[a+1]==10) ||
   (doc[a]>=161 && doc[a]<=247 && doc[a+1]>=161 && doc[a+1]<255))) return 2;
 return 1;
}
static W home(W a){while(a && !newline(a-1)) --a;return a;}
static W end(W a){while(a<len && !newline(a)) ++a;return a;}
static W prev(W a){W p;if(!a)return 0;
 if(newline(a-1))return a>=2 && doc[a-2]==13 && doc[a-1]==10?a-2:a-1;
 p=a-1;while(p && doc[p]>=161 && doc[p-1]>=161)--p;
 while(p+unit(p)<a)p+=unit(p);return p;
}
static W next(W a){W e=end(a);return e==len?len+1:e+unit(e);}
static W above(W a){return home(prev(a));}
static W at(W a,W n){W target=a+n;while(a<len && !newline(a) && a+unit(a)<=target)a+=unit(a);return a;}
static void vertical(U down,U count){W a=home(pos),x=pos-a,b;
 while(count--){b=down?next(a):above(a);if(b>len||a==b)break;a=b;}
 pos=at(a,x);
}
static void reset(void){sys(13);memset(cache,' ',sizeof cache);}
static void draw(U y){U i=0,j=32,*old=cache[y];
 if(!memcmp(old,line,32))return;
 while(i<32 && old[i]==line[i])++i;if(i==32)return;
 while(j>i && old[j-1]==line[j-1])--j;
 if(chinese){while(i && line[i-1]>=161)--i;while(j<32 && line[j]>=161)++j;}
 COL=i;ROW=y;sys(2);
 memcpy(old+i,line+i,j-i);
 for(;i<j;i++){IO[0]=line[i];sys(0);}
}
static void label(U y,const char* text){U n=strlen(text);memset(line,' ',32);memcpy(line,text,n>32?32:n);draw(y);}
static U key(U raw){sys(raw?14:12);return IO[0];}
static U ask(const char* text){U k;label(rows,text);k=key(1);return k>='a'&&k<='z'?k-32:k;}
static void render(void){W a=home(pos),p,x=pos-a,q;U i,j,w;
 if(a<top)top=a;
 p=top;for(i=0;i<rows && p<a;i++)p=next(p);
 if(i==rows){top=a;for(i=1;i<rows && top;i++)top=above(top);}
 if(x<left)left=x;if(x>=left+31)left=x-30;
 p=top;
 for(i=0;i<rows;i++){
   memset(line,' ',32);j=0;
   if(p<=len){q=at(p,left);if(q<p+left && q<len && !newline(q)){q+=unit(q);j=1;}
     while(j<32){
       if(q==pos)line[j++]='|';
       if(q>=len||newline(q))break;
       w=unit(q);if(j+w>32)break;
       if(w==2){line[j++]=chinese?doc[q]:'?';line[j++]=chinese?doc[q+1]:'?';}
       else line[j++]=doc[q]>=32 && doc[q]<127?doc[q]:' ';
       q+=w;
     }
     p=next(p);
   }
   draw(i);
 }
 memset(line,' ',32);memcpy(line,NAME,strlen(NAME));line[12]=dirty?'*':' ';
 memcpy(line+14,over?"OVR":"INS",3);memcpy(line+18,"F1 Help Alt+F",13);draw(rows);
}
static U file(U save){U rc;W p=0,n;
 rc=sys(save?8:5);if(rc)return rc;
 if(!save){if(SIZE>CAP){sys(11);return 5;}len=(W)SIZE;}
 while(p<len){n=len-p;if(n>512)n=512;COUNT=n;
  if(save)memcpy(IO,doc+p,n);
  rc=sys(save?9:7);if(rc||COUNT!=n){sys(11);return rc?rc:1;}
  if(!save)memcpy(doc+p,IO,n);p+=n;
 }
 return sys(10);
}
static U save(void){U rc=file(1);if(rc){sys(11);ask(rc==4?"Disk full! Not saved. Any key":"Save failed! Any key");return 0;}dirty=0;return 1;}
static void change(W a,W b,const U *src,U n){
 if(len-(b-a)+n>CAP){ask("Buffer full! Any key");return;}
 memmove(doc+a+n,doc+b,len-b);if(n)memcpy(doc+a,src,n);
 len=len-(b-a)+n;pos=a+n;dirty=1;if(top>a)top=home(a);
}
static void help(void){
 label(0,"EDIT   Keyboard help");label(1,"Arrows      Move by character");
 label(2,"Home End    Line start/end");label(3,"Ctrl+Home/End  File start/end");
 label(4,"PgUp PgDn   Previous/next page");label(5,"Ctrl+Up/Down   Scroll a line");
 label(6,"Ins         Insert/overwrite");label(7,"Del Bksp    Delete next/prev");
 label(8,"Enter Tab   New line/4 spaces");label(9,"Ctrl+Y      Delete line");
 label(10,"Alt+F File   Alt+H F1 Help");label(11,"F2 Save    Esc Quit");
 ask("Press a key to return");
}
U editor(void){U k,t,rc,pair[2];W a,b;
 if(!*ARG || strlen(ARG)>12)return 10;
 strcpy(NAME,ARG);sys(3);rows=HEIGHT-1;chinese=HEIGHT==14;
 rc=file(0);if(rc && rc!=2)return rc;
 reset();
 for(;;){render();k=key(0);t=TAIL;
  if(t || (k>=32 && k<127)){
    pair[0]=k;pair[1]=t;
    change(pos,over && pos<len && !newline(pos)?pos+unit(pos):pos,pair,t?2:1);continue;
  }
  switch(k){
   case 128:vertical(0,1);break;case 130:vertical(1,1);break;
   case 129:pos=prev(pos);break;case 131:if(pos<len)pos+=unit(pos);break;
   case 132:pos=home(pos);break;case 133:pos=end(pos);break;
   case 134:vertical(0,rows);break;case 135:vertical(1,rows);break;
   case 136:over=!over;break;
   case 137:if(top){top=above(top);a=top;for(k=1;k<rows && a<len;k++)a=next(a);if(a<=len && pos>=next(a))vertical(0,1);}break;
   case 139:a=next(top);if(a<=len){top=a;if(pos<top)vertical(1,1);}break;
   case 141:pos=0;break;case 142:pos=len;break;
   case 13:change(pos,pos,(const U*)"\r\n",2);break;
   case 9:change(pos,pos,(const U*)"    ",4);break;
   case 8:if(pos)change(prev(pos),pos,0,0);break;
   case 127:if(pos<len)change(pos,pos+unit(pos),0,0);break;
   case 25:a=home(pos);b=next(pos);if(b>len){b=len;a=prev(a);}if(a!=b)change(a,b,0,0);break;
   case 144:case 232:help();break;
   case 145:case 19:save();break;
   case 230:k=ask("S Save  X Save+Exit  Q Quit");
    if(k=='S'){save();break;}if(k=='X'){if(save())goto done;break;}if(k!='Q')break;
   case 27:case 3:
    if(!dirty)goto done;
    k=ask("Save changes? Y/N/Esc");if(k=='N'||(k=='Y'&&save()))goto done;break;
  }
 }
done:reset();return 0;
}
