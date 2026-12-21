uniform vec2 resolution;
uniform float t, power, motion, fill, heat;
uniform bool water;

float hash(vec2 p) {
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 a=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(a),hash(a+vec2(1,0)),f.x),
             mix(hash(a+vec2(0,1)),hash(a+1.),f.x),f.y);
}
const mat2 rot=mat2(.8,.6,-.6,.8);
float fbm(vec2 p){
  float f=0., w=.52;
  for(int i=0;i<5;i++){ f+=noise(p)*w; p=rot*p*2.12+11.5; w*=.5; }
  return f;
}
uniform sampler2D alpine, embers;
uniform bool camp;

vec3 lake(vec2 p,float x){
  float d=.46+.12*fill-p.y;
  // Sample the same forest edge on both sides of the reflection plane.
  vec2 bank=vec2(x,.055+1.65*abs(d));
  vec3 horizon=texture2D(alpine,bank).rgb;
  if(d<=0.) return horizon;
  vec2 q=vec2(p.x*7.,17.)/(d+.08);
  float a=fbm(q+vec2(t*.8,t*2.))-.5;
  float b=noise(q*2.7-t)-.5;
  vec2 slope=vec2(b*.08,a*.65+b*.09)*(.08+motion)*smoothstep(0.,.15,d);
  vec3 sky=texture2D(alpine,bank+slope).rgb;
  float glint=exp(-abs(x+slope.x-.728)*48.-abs(d+slope.y-.11)*7.);
  vec3 surface=mix(sky,vec3(.025,.105,.14),clamp(d*1.35-a*.3,.04,.86));
  float mist=fbm(p*6.-vec2(t*.18,t*.32));
  vec3 reflected=surface+vec3(1.,.65,.29)*glint*max(0.,a*7.)+heat*heat*mist*.22;
  return mix(horizon,reflected,smoothstep(0.,.018,d));
}

vec3 hearth(vec2 p,float x){
  vec3 col=texture2D(embers,vec2(x,p.y)).rgb;
  vec2 q=p-vec2(0.,.155);
  float h=q.y/(.17+.64*sqrt(power));
  float glow=power*exp(-5.*length(q));
  col*=.68+.46*power;
  col+=vec3(.55,.17,.025)*glow;
  if(power>0. && h>0. && h<1.3 && abs(q.x)<.75){
    vec2 uv=vec2(q.x*6.,h*2.8-t*2.6);
    float bend=(fbm(uv*.78)-.5)*(.24+motion)*h;
    float density=0.;
    for(int i=0;i<5;i++){
      float z=float(i)*.25-.5;
      vec2 v=uv+vec2(bend*6.+z*9.,z*23.);
      vec2 ribbon=v*vec2(1.85,.85)+noise(v*2.);
      float n=fbm(ribbon);
      float edge=length(vec3((q.x+bend)*2.55,h,z));
      density+=smoothstep(-.06,.32,n*1.55-.21-edge)*(.4+n);
    }
    density*=(1.-smoothstep(.42,.7,abs(q.x)))*sqrt(power)*smoothstep(.01,.22,h+.15*(noise(p*26.)-.5)+.09*col.r)*(1.-smoothstep(.72,1.3,h));
    // Dark foreground bark occludes the roots of the flame.
    density*=smoothstep(.0,.13,q.y+.065*col.r);
    vec3 light=vec3(1.)-exp(-vec3(3.1,.92,.23)*density);
    col=1.-(1.-col)*(1.-light);
  }
  if(camp){
    float u=p.x/.235, y=p.y-.665;
    float rim=length(vec2(u,y/.059));
    if(abs(u)<1. && y<0. && y>-.253-.051*sqrt(1.-u*u)){
      float metal=.07+.42*pow(abs(u),8.)+.34*exp(-80.*(u+.52)*(u+.52))+.05*hash(p);
      col=vec3(.75,.85,1.)*metal+power*vec3(1.,.31,.045)*exp(-14.*abs(y+.29));
    }
    if(rim<1.) col=vec3(.045)+vec3(.14,.23,.31)*smoothstep(.0,.025,fill)*smoothstep(.0,.06,y+.057+fill*.07)*(.65+noise(p*90.+t)*heat);
    col=mix(col,vec3(.84,.8,.72),1.-smoothstep(.018,.055,abs(rim-1.)));
    if(y>0. && fill>0.) col+=smoothstep(.48,.83,fbm(p*9.-vec2(0.,t)))*heat*.55*exp(-u*u*2.-y*5.);
  }
  return col;
}
void main(){
  vec2 p=gl_FragCoord.xy/resolution;
  float aspect=resolution.x/resolution.y;
  p.x=(p.x-.5)*aspect;
  float x=p.x/max(1.7778,aspect)+.5;
  vec3 rgb=water?lake(p,x+.21*max(0.,1.-aspect/1.7778)):hearth(p,x);
  gl_FragColor=vec4(rgb,1.);
}
