#include <cmath>
#include <cstdio>
#include <algorithm>
using namespace std;
double merge(double a,double b,double k){double h=max(k-abs(a-b),0.);return min(a,b)-h*h*.25/k;}
double field(double x,double y,double z){
 double a=abs(x)-.388-.21*(y-.52);
 return merge((sqrt(x*x+pow((y+.34)*1.32,2)+z*z*1.35)-.975)*.79,
 (sqrt(a*a+pow((y-.51)*.40,2)+z*z*1.12)-.295)*.83,.12);
}
double gauss(double v,double w){return exp(-v*v/w/w);}
double clamp1(double v){return min(1.,max(0.,v));}
int main(){
 int N=960;
 for(int j=0;j<N;j++)for(int i=0;i<N;i++){
 double u=(i-N*.5)*2.65/N,v=(N*.5-j)*2.65/N+.10,x=u*.993-v*.118,y=u*.118+v*.993,z=1.2;
 for(int k=0;k<110&&z>0;k++){double d=field(x,y,z); if(d<.00001)break; z-=d;}
 if(z<=0||field(x,y,z)>.0001){fwrite("\0\0\0\0",1,4,stdout);continue;}
 double e=.0001,d=field(x,y,z),a=field(x+e,y,z)-d,b=field(x,y+e,z)-d,c=field(x,y,z+e)-d,l=sqrt(a*a+b*b+c*c);a/=l;b/=l;c/=l;
 double light=clamp1(.49+.48*(-.46*a+.76*b+.5*c));
 double shade=.62+.42*sqrt(light)+.10*pow(1-c,3);
 double ear=pow((abs(x)-.378-.21*(y-.52))/.143,2)+pow((y-.77)/.405,2);
 double blush=gauss(abs(x+.04)-.55,.138)*gauss(y+.535,.08);
 double ao=gauss(y-.30,.15)*gauss(abs(x)-.34,.23)*.12;
 double red=shade-ao+.12*blush,green=shade+.015-ao-.14*blush,blue=shade+.054-ao-.11*blush;
 if(ear<1.17){
 double k=clamp1((1.17-ear)*5);
 double t=.96-.23*ear+.14*(.77-y);
 red=red*(1-k)+k*(t+.14);green=green*(1-k)+k*(t-.135);blue=blue*(1-k)+k*(t-.09);
 }
 // Rounded vertical slots echo the two strokes of the outline mark.
 double ex=abs(x+.036)-.335,ey=y+.38;
 double cap=max(abs(ey)-.098,0.);
 double eye=hypot(ex,cap);
 double shadow=gauss(eye,.102)*.25;
 red-=shadow;green-=shadow;blue-=shadow;
 if(eye<.073){
 double val=.047+.033*pow(eye/.073,3)+.052*gauss(ey-.119,.035);
 red=val;green=val+.004;blue=val+.022;
 }
 for(double f:{red,green,blue,1.})putchar(round(clamp1(f)*255));
 }}
