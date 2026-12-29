#include <cmath>
#include <algorithm>
#include <cstdio>
#include <cstdlib>
using namespace std;
float grid[128*128*128];
float mix(float a,float b,float t){return a+(b-a)*t;}
float sq(float x){return x*x;}
float sat(float a){return min(1.f,max(a,0.f));}
float smooth(float t){return t*t*(3-2*t);}
float noise(float x,float y,float z){
 int a=floor(x),b=floor(y),c=floor(z);
 float u=smooth(x-a),v=smooth(y-b),w=smooth(z-c);
 int k=(a+128*b+16384*c)&2097151;
 auto n=[&](int i){return grid[(k+i)&2097151];};
 auto m=[&](int i){return mix(mix(n(i),n(i+1),u),mix(n(i+128),n(i+129),u),v);};
 return mix(m(0),m(16384),w);
}
float density(float x,float y,float z,int steps){
 float f=.62-abs(z)*.67-y+.34*cos(x*3)+.21*sin(x*5+.4)+.47*abs(x)-1.17;
 if(f< -1.2)return -1;
 float a=.64;
 for(int k=0;k<steps;k++){f+=a*noise(x,y,z);a*=.54;x=x*2.08+1;y=y*2.08+13;z=z*2.08+22;}
 return f;
}
unsigned char img[1152][2304][3];
int main(int argc, char**){
 const bool night=argc>1;
 for(float&v:grid)v=rand()/(float)RAND_MAX*2-1;
 #pragma omp parallel for schedule(dynamic)
 for(int j=0;j<1152;j++)for(int i=0;i<2304;i++){
 float x=(i-1152)/250.f,y=(1152-j)/250.f;
 // Raise the distant bank in the central valley for portrait crops.
 if(night)y-=.64f*exp(-x*x*.6f)+.22f;
 float A=0,L=0;
 for(float z=-1.85;z<1.85&&A<.997;z+=.033){
 float d=density(x,y,z,8);
 if(d<=0)continue;
 float l=sat(.26+(d-density(x+.08,y+.25,z-.15,6))*1.02);
 float k=(1-A)*sat(d*.44);A+=k;L+=k*l;
 }
 float t=sat(y/4.6);
 float r=125+111*t,g=183+64*t,b=250+5*t;
 float grain=noise(i,j,7)*4;
 int k=0;
 if(night){
   float h=j/1152.f;
   float stars=pow(sat(noise(i/3.f,j/3.f,23)),55.f);
   float light=stars*.85f;
   float sky[]={8+45*h*h,15+60*h*h,39+99*h*h};
   float shadow[]={13,21,53},silver[]={144,171,210};
   for(;k<3;k++){
     float air=mix(sky[k],248.f,light);
     img[j][i][k]=clamp(air*(1-A)+shadow[k]*A+silver[k]*L+grain*.58f,0.f,255.f);
   }
   continue;
 }
 for(float v:{r*(1-A)+A*155+L*109,g*(1-A)+A*192+L*74,b*(1-A)+A*241+L*26})img[j][i][k++]=clamp(v+grain,0.f,255.f);
 }
 fwrite(img,1,sizeof(img),stdout);}
