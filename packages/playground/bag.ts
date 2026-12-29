import * as T from "three";
import { extend, type Loaded, noise, scanned } from "./surfaces.ts";

// A used bag: the fill has settled, the hide is scuffed and it hangs on chain.
// All of it is drawn over the solved cylinder. Dents still come from PhysZ.
const slump = /* glsl */ `${noise}
float settle(vec3 p){
float t=(p.y+1.8)/1.2,a=atan(p.z,p.x);
float low=(t-.27)/.24,high=(t-.8)/.13;
vec2 round=vec2(cos(a),sin(a));
float s=.0125*exp(-low*low)-.0085*exp(-high*high)+.011*(mottles(round*1.6+t*vec2(3.1,2.3)+4.)-.5);
// The tape draws the hide into short folds.
float tape=min(abs(p.y+.75),abs(p.y+1.65))-.035;
// host input: folds that the tape draws, a shape.
s+=.0035*sin(a*17.+5.*mottle(round*3.))*exp(-pow(max(tape,0.)/.045,2.));
return s*min(1.,length(p.xz)/.17);}
`;
const slumped: [string, string][] = [
	["common", `@\n${slump}`],
	[
		"beginnormal_vertex",
		`@
{vec3 side=normalize(vec3(position.x,1e-5,position.z)),turn=vec3(-side.z,0.,side.x);
float s=settle(position),e=.004;
objectNormal=normalize(objectNormal-step(.5,length(objectNormal.xz))*(turn*(settle(position+turn*e)-s)+vec3(0.,settle(position+vec3(0.,e,0.))-s,0.))/e);}`,
	],
	[
		"begin_vertex",
		"@\ntransformed+=normalize(vec3(position.x,1e-5,position.z))*settle(position);",
	],
];
function settled(material: T.Material) {
	const draw = material.onBeforeCompile;
	const key = material.customProgramCacheKey();
	extend(material, "", {}, slumped, []);
	const bend = material.onBeforeCompile;
	material.onBeforeCompile = (shader, renderer) => {
		draw.call(material, shader, renderer);
		bend.call(material, shader, renderer);
	};
	material.customProgramCacheKey = () => key + "slumped";
	return material;
}

export function wornBag(
	bag: T.Object3D,
	leather: Loaded,
	wet: T.IUniform = { value: 0 },
) {
	const part = (name: string) => bag.getObjectByName(name) as T.Mesh;
	const hide = (color: T.Color, finish: string) =>
		settled(
			scanned(
				leather,
				0.3,
				{ color, roughness: 0.75 },
				`${finish}
// Waxed hide darkens a little and shines where water runs down it.
float runs=wet*mix(.35,1.,smoothstep(.4,.62,mottles(vec2(atan(local.z,local.x)*9.,local.y*1.3))));
diffuseColor.rgb*=1.-.3*wet-.3*runs;roughnessFactor=mix(roughnessFactor,.16,.8*runs);`,
				{ wet },
				2,
			),
		);
	// Two panels meet in a stitched seam. Gloves have scuffed the middle.
	part("bag").material = hide(
		new T.Color(2.3, 1.7, 1.6),
		`float along=atan(local.z,local.x)*.18-.3;
float worn=mottles(vec2(along,local.y)*7.),mark=mottles(vec2(along*30.,local.y*9.)+7.),fine=mottles(vec2(along*160.,local.y*70.)),dirt=smoothstep(-1.45,-1.8,local.y+.12*mark);
diffuseColor.rgb*=mix(.55,1.12,worn);roughnessFactor*=mix(1.2,.8,worn);
// host input: where gloves scuffed the hide, a shape.
float scuff=smoothstep(.56,.75,mark*.6+worn*.5)*exp(-pow((local.y+1.25)/.33,2.));
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.3,.2,.16),.6*scuff*smoothstep(.38,.62,fine));
// Old hide cracks along the grain. Hands and floor leave dirt low down.
float crack=smoothstep(.05,.0,abs(mottles(vec2(along*52.,local.y*31.)+3.)-.5))*smoothstep(.45,.7,worn);
diffuseColor.rgb*=1.-.4*crack-.35*dirt*fine;roughnessFactor+=.15*dirt;roughnessFactor+=.2*scuff;
diffuseColor.rgb*=mix(.6,1.,smoothstep(-1.8,-1.6,local.y+.1*mark));
diffuseColor.rgb*=1.-.75*smoothstep(.003,.0006,abs(along));
float stitch=step(abs(abs(along)-.009),.0011)*step(fract(local.y*95.),.62);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.55,.48,.38),stitch);`,
	);
	part("bands").material = hide(
		new T.Color(0.2, 0.2, 0.21),
		`float rows=abs(abs(local.y+1.2)-.45),edge=.035-rows;
float worn=mottles(vec2(atan(local.z,local.x)*3.,local.y*20.));
diffuseColor.rgb*=mix(.6,1.5,worn);
float stitch=step(abs(edge-.006),.0009)*step(fract(atan(local.z,local.x)*18.*2.),.6);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.4,.38,.34),stitch);`,
	);
	const zinc = scanned(
		leather,
		0.12,
		{ color: 0xffffff, metalness: 1, roughness: 1 },
		`float dull=mottles(at.xy*60.+at.z*50.);
diffuseColor.rgb=mix(vec3(.3,.29,.28),vec3(.12,.075,.045),smoothstep(.55,.75,dull));
metalnessFactor=mix(.95,.2,smoothstep(.55,.75,dull));roughnessFactor=mix(.42,.85,dull);`,
	);
	for (const name of ["cap", "rings", "swivel", "mount"])
		part(name).material = zinc;
	// Welded links, each turned a quarter against the last.
	const wire = part("chains");
	const link = new T.TorusGeometry(0.0095, 0.0026, 10, 20).scale(1, 1.55, 1);
	const each = 19;
	const chain = new T.InstancedMesh(link, zinc, 4 * each);
	const [low, high, up] = [
		new T.Vector3(),
		new T.Vector3(0, -0.118, 0),
		new T.Vector3(0, 1, 0),
	];
	const pose = new T.Object3D();
	for (let k = 0; k < 4; k++) {
		const a = ((2 * k + 1) * Math.PI) / 4;
		low.set(0.11 * Math.cos(a), -0.535, 0.11 * Math.sin(a));
		const line = high.clone().sub(low);
		const turn = new T.Quaternion().setFromUnitVectors(
			up,
			line.clone().normalize(),
		);
		for (let i = 0; i < each; i++) {
			pose.position.copy(low).addScaledVector(line, (i + 0.5) / each);
			pose.quaternion
				.copy(turn)
				.multiply(
					new T.Quaternion().setFromAxisAngle(up, (i % 2) * (Math.PI / 2) + a),
				);
			pose.updateMatrix();
			chain.setMatrixAt(k * each + i, pose.matrix);
		}
	}
	chain.castShadow = chain.receiveShadow = true;
	wire.parent!.add(chain);
	wire.removeFromParent();
}
