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
vec3 flame(vec2 p){
  float e=sqrt(power);
  vec3 col=vec3(.024,.028,.039);
  if(power<=0.) return col;
  float y=p.y-.18;
  vec2 q=vec2(p.x,y/(.22+e*.67));
  float glow=exp(-4.8*length(vec2(q.x,q.y*.68)));
  col+=vec3(.58,.104,.012)*glow*e;
  float flick=t*(.65+motion*.6);
  for(int i=0;i<3;i++){
    float k=float(i);
    vec2 v=q;
    v.x+=.11*(k-1.)+.06*sin(t*2.+k*3.)*q.y;
    v.y*=1.+.55*abs(k-1.);
    vec2 flow=v*vec2(7.,3.)-vec2(k*7.,flick*2.7);
    float warp=fbm(flow*.78)-.5;
    v.x+=warp*(.12+motion*.58)*(.3+v.y);
    float n=fbm(flow+vec2(warp*3.,-warp*1.6)+v*vec2(5.,1.));
    float d=1.-length(vec2(v.x*(4.8+1.7*v.y),v.y*1.46))+(n-.52)*1.65;
    d*=smoothstep(-.045,.06,y+warp*.06);
    float rim=smoothstep(.0,.09,d);
    vec3 f=mix(vec3(.91,.105,.006),vec3(1.,.64,.034),smoothstep(.01,.44,d));
    f=mix(f,vec3(1.,.99,.74),smoothstep(.34,.88,d));
    col+=f*rim*vec3(.91,.68,.45)*(.7+.3*n);
  }
  for(int i=0;i<3;i++){
    vec2 z=vec2(p.x+.04*sin(y*9.-t+float(i)),y-t*(.13+.05*float(i)))*vec2(24.,12.)+float(i)*8.;
    vec2 cell=floor(z);
    float seed=hash(cell);
    vec2 offset=vec2(hash(cell+19.),hash(cell+7.))*.64+.18;
    vec2 r=fract(z)-offset;
    r.x+=r.y*.26*sin(17.*seed);
    float spark=1.-smoothstep(0.,.032+.053*seed,length(r*vec2(1.,.56)));
    float fade=exp(-8.*abs(p.x-.055*sin(6.*y-t)))*(1.-smoothstep(.1,.76,y));
    col+=vec3(2.4,1.25,.28)*spark*step(.68,seed)*smoothstep(.0,.15,y)*fade*e;
  }
  vec2 rock=vec2(p.x,y)*vec2(16.,36.);
  float n=fbm(rock*1.2);
  float bed=1.-smoothstep(-.03,.02,y+.05+abs(p.x)*.15-.12*n);
  float ember=pow(n,3.)*9.*exp(-9.*abs(y)-3.2*abs(p.x))*e;
  return mix(col,vec3(.045,.031,.028)+vec3(1.7,.25,.014)*ember,bed);
}

float waves(vec2 p){
  float a=.48, h=0.;
  for(int i=0;i<5;i++){
    vec2 z=p+noise(p)*.82;
    h+=a*(sin(z.x+t*1.1)+.57*sin(z.y*1.47-t*1.4));
    p=rot*p*2.07;
    a*=.43;
  }
  return h;
}
vec3 sea(vec2 p){
  float horizon=.42+fill*.28;
  vec3 ray=normalize(vec3(p.x,p.y-horizon,-1.15));
  vec3 sun=normalize(vec3(.29,.14,-1.));
  float s=max(0.,dot(ray,sun));
  vec3 sky=mix(vec3(.99,.79,.58),vec3(.17,.40,.61),smoothstep(-.03,.38,ray.y));
  sky+=vec3(.88,.62,.34)*(pow(s,90.)*.6+pow(s,2400.)*2.);
  float cloud=fbm(p*vec2(3.,13.)+t*.015);
  sky=mix(sky,vec3(.98,.83,.72),smoothstep(.56,.8,cloud)*.55);
  if(ray.y>=0.)return sky;
  vec2 uv=ray.xz/(-ray.y+.003);
  float delta=.012+min(.4,.001*length(uv));
  float h=waves(uv);
  vec2 slope=vec2(waves(uv+vec2(delta,0)),waves(uv+vec2(0,delta)))-h;
  slope*=(.007+.115*motion+.025*heat)/delta;
  vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
  vec3 ref=reflect(ray,normal);
  float fresnel=pow(1.-clamp(dot(-ray,normal),0.,1.),3.);
  vec3 deep=mix(vec3(.008,.084,.136),vec3(.038,.46,.52),clamp(.49+h*.45+slope.y*.8,0.,1.));
  vec3 reflected=mix(vec3(.83,.83,.77),vec3(.17,.43,.63),smoothstep(0.,.65,ref.y));
  float shine=max(0.,dot(ref,sun));
  vec3 col=mix(deep,reflected,.18+fresnel*.78);
  col+=vec3(1.,.76,.46)*(pow(shine,100.)*.41+pow(shine,1600.)*2.6);
  return mix(col,sky,exp(ray.y*55.)*.84);
}
void main(){
  vec2 p=gl_FragCoord.xy/resolution;
  p.x=(p.x-.5)*resolution.x/resolution.y;
  vec3 color=water?sea(p):flame(p);
  gl_FragColor=vec4(color,1.);
}
