precision highp float;
varying vec2 uv;
uniform float time, blink, jump, cuddle;
uniform int pose; // 0 sitting, 1 sleeping, 2 waving
uniform vec2 twitch;
float bend;
float earBend(float x) { return bend + (x<0. ? twitch.x : twitch.y); }
vec3 paw;

float sq(float x) { return x*x; }
float soft(float x,float w) { return exp(-sq(x/w)); }
mat2 turn(float a) { return mat2(cos(a),sin(a),-sin(a),cos(a)); }

// The ellipsoids and smooth union from scripts/logo.cpp in model space.
float pawDistance(vec3 p) {
  return length((p-paw)*vec3(1.,.81,1.))-.206;
}
float field(vec3 p) {
  float head=(length((p+vec3(0,.34,0))*vec3(1,1.32,1.162))-.975)*.74;
  float earX=abs(p.x)-.388-earBend(p.x)*(p.y-.52);
  float ears=(length(vec3(earX,(p.y-.51)*.4,p.z*1.058))-.295)*.8;
  float d=min(head,ears)-sq(max(.12-abs(head-ears),0.))/.48;
  return pose==2 ? min(d,pawDistance(p)) : d;
}

vec3 paint(vec3 p,vec3 n) {
  float light=clamp(.49+.48*dot(vec3(-.46,.76,.5),n),0.,1.);
  float shade=.62+.42*sqrt(light)+.10*pow(max(0.,1.-n.z),3.);
  vec3 color=vec3(shade)+vec3(0,.015,.054);
  if(pose==2 && pawDistance(p)<.001){
    vec2 q=p.xy-paw.xy;
    float pad=soft(q.x,.10)*soft(q.y+.052,.09)
      +soft(abs(q.x)-.091,.043)*soft(q.y-.082,.052)
      +soft(q.x,.043)*soft(q.y-.122,.052);
    return color+pad*vec3(.09,-.31,-.25);
  }
  float x=p.x,y=p.y;
  color-=soft(y-.30,.15)*soft(abs(x)-.34,.23)*.12;
  color+=vec3(.12,-.14,-.11)*(1.+.8*cuddle)*soft(abs(x+.04)-.55,.138+.04*cuddle)*soft(y+.535,.08+.025*cuddle);
  float ear=sq((abs(x)-.378-earBend(x)*(y-.52))/.143)+sq((y-.77)/.405);
  color=mix(color,vec3(.14,-.135,-.09)+.96-.23*ear+.14*(.77-y),clamp((1.17-ear)*5.,0.,1.));

  float ex=abs(x+.036)-.335,ey=y+.38;
  float happy=smoothstep(.72,.96,jump);
  float shut=pose==1 ? max(blink,1.-jump) : max(cuddle,max(blink,happy));
  float eye=length(vec2(ex,max(abs(ey)-.098*(1.-shut),0.)));
  float lid=length(vec2(max(abs(ex)-.098,0.),ey+(.025-2.8*sq(ex))*(pose==1?1.:1.-2.4*happy)))*2.55;
  eye=mix(eye,lid,smoothstep(.55,1.,shut));
  color-=soft(eye,.102)*.25;
  vec3 ink=vec3(.047,.051,.069)+.033*pow(min(1.,eye/.073),3.)+.052*soft(ey-.119,.035);
  return mix(ink,color,smoothstep(.064,.082,eye));
}

void main(){
  float t=time*1.570796;
  float wave=sin(4.*t)*sq(.5+.5*cos(t));
  bend=.21+(pose==1?.18+.03*cos(2.*t):.045*sin(2.*t)+.05*wave)+.11*jump+.09*cuddle;
  paw=vec3(.93+.107*wave,-.32+.105*cos(t)+.045*cos(4.*t),.63);
  float tilt=pose==1?.38+.025*sin(2.*t):pose==2?-.13+.055*wave:.075+.032*sin(t);
  mat2 yaw=turn(.065*sin(t)+.085*jump);
  vec3 p=vec3(uv*(pose==1?3.12:pose==2?2.91:2.79),1.35);
  p.y+=.10-.034*sin(2.*t);
  p.xy=turn(tilt)*p.xy;
  p.xz=yaw*p.xz;
  vec3 ray=vec3(0,0,-1);
  ray.xz=yaw*ray.xz;
  float travel=0.;
  for(int i=0;i<64;i++){
    float d=field(p);
    if(d<.0005)break;
    travel+=d;
    if(travel>2.5)break;
    p+=ray*d;
  }
  if(travel>2.5 || field(p)>.001){gl_FragColor=vec4(0);return;}
  vec2 e=vec2(.001,0);
  vec3 n=normalize(vec3(field(p+e.xyy),field(p+e.yxy),field(p+e.yyx))-field(p));
  n.xz=turn(-.065*sin(t)-.085*jump)*n.xz;
  gl_FragColor=vec4(paint(p,n),1);
}
