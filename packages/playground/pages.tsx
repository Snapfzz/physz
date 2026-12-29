// The interface of every scene, drawn with Goozz UI in its Business
// material. build.tsx renders it once. The scene scripts find the parts by id.
import { Alert } from "@goozz-ui/ui/alert";
import { Inspector } from "@goozz-ui/ui/app-shell";
import { Button } from "@goozz-ui/ui/button";
import { Card } from "@goozz-ui/ui/card";
import { ChevronGlyph } from "@goozz-ui/ui/glyphs";
import { Progress } from "@goozz-ui/ui/progress";
import { Toggle } from "@goozz-ui/ui/toggle-group";
import type { ReactNode } from "react";
import { calls, gear, items } from "./calls.ts";
import { Check, Dial, Pick, Readings, Version } from "./ui.tsx";

export type Parts = {
	version: string;
	/** File name and label of each GLB. */
	models: [path: string, label: string][];
	/** Names of downloads. Offline copies have none: nothing serves them. */
	zip?: string;
	sdk?: string;
	/** Bytes the page fetches. Offline copies fetch nothing. */
	bytes: number;
};
type Page = {
	/** Page file, its script and its name in the menu. */
	file: string;
	script: string;
	name: string;
	note: string;
	title: string;
	description: string;
	canvas: string;
	/** First file is shown first. */
	sources: string[];
	header: ReactNode;
	picks: ReactNode;
	dock: ReactNode;
	dockName?: string;
	/** Drawn over the picture. */
	over?: ReactNode;
	/** An application of the framework, listed apart from the scenes. */
	built?: boolean;
	about: (parts: Parts) => ReactNode;
};

const Part = ({ name, children }: { name: string; children: ReactNode }) => (
	<section>
		<h2>{name}</h2>
		{children}
	</section>
);
const List = ({ items }: { items: string[] }) => (
	<ul>
		{items.map((item) => (
			<li key={item}>{item}</li>
		))}
	</ul>
);
const Fold = (props: { name: string; id?: string; children: ReactNode }) => (
	<details id={props.id} className="gz-accordion__item">
		<summary className="gz-accordion__trigger">
			{props.name}
			<ChevronGlyph />
		</summary>
		<div className="gz-accordion__inner">{props.children}</div>
	</details>
);
const Act = (props: { id: string; children: ReactNode; main?: boolean }) => (
	<Button
		id={props.id}
		type="button"
		variant={props.main ? "primary" : "outline"}
	>
		{props.children}
	</Button>
);
const State = ({ children }: { children: ReactNode }) => (
	<p className="state">{children}</p>
);

export const pages: Page[] = [
	{
		file: "forest",
		script: "forest",
		name: "Forest",
		note: "A spring morning from one file",
		title: "Forest with a river, sun, mist and rain",
		description:
			"Walk up a forest river on a misty morning that PhysZ solves in your browser. Let it rain, set the wind, raise the river or push a stone.",
		canvas: "Forest river",
		sources: ["forest.ts", "woodland.ts"],
		header: (
			<>
				<div className="scene">
					<h1>Forest river</h1>
					<State>
						<time id="tick" className="case" />
					</State>
				</div>
				<output id="slow" hidden>
					This browser has no WebGPU, so the scene draws slowly. Use a current
					Chrome, Edge or Safari for full speed.
				</output>
				<Readings
					items={[
						["River in", "inflow", "—"],
						["River out", "outflow", "—"],
						["Ground water", "ground", "—"],
						["Under the trees", "under", "—"],
						["Above them", "over", "—"],
						["Mist", "mist", "—"],
						["Stone", "stone", "—"],
					]}
				/>
			</>
		),
		picks: (
			<>
				<Pick
					id="view"
					name="View"
					options={[
						["river", "Along the river"],
						["valley", "Valley"],
						["close", "Close"],
					]}
				/>
				<Pick
					id="pace"
					name="Pace"
					options={[
						["1", "Real time"],
						["10", "10 times faster"],
					]}
				/>
			</>
		),
		dock: (
			<>
				<div className="row">
					<Act id="play" main>
						Pause
					</Act>
					<Act id="dig">Dig here</Act>
					<Act id="push">Push a stone</Act>
					<Act id="fell">Fell a tree</Act>
					<Act id="reset">Reset</Act>
				</div>
				<div className="dials">
					<Dial
						id="rain"
						name="Rain"
						out="rate"
						first="0"
						unit="mm/h"
						min={0}
						max={100}
					/>
					<Dial
						id="river"
						name="River"
						out="feed"
						first="1.8"
						unit="m³/s"
						min={0}
						max={40}
						step={0.1}
						value={1.8}
					/>
					<Dial
						id="wind"
						name="Wind above"
						out="gust"
						first="1.4"
						unit="m/s"
						min={0}
						max={30}
						step={0.1}
						value={1.4}
					/>
				</div>
			</>
		),
		about: () => (
			<>
				<Part name="About this scene">
					<p>
						A valley of 256 by 256 metres, opened from one short file. PhysZ
						solves the water that runs over the ground, soaks in and flows to
						the river below it. The rest is drawn.
					</p>
					<p>
						Rain on the hills upstream swells the river within minutes. Set the
						pace to ten times faster to watch it rise.
					</p>
					<p>
						It opens at half past seven on a clear spring morning. The mist is
						water that left the ground, the leaves and the river, or came as
						vapour with the air, and it clears when the sun has warmed the wood.
					</p>
					<p>
						Click anything. A stone takes a shove, a tree is cut and falls away
						from you, the ground gives a spade of soil, and the water takes a
						stone that you throw. Raise the river until the flood rolls the
						large stones away.
					</p>
					<p>
						Fast water cuts the banks, and soil that stands too steep slides.
						Trees hold the soil with their roots, slow the river, catch the
						first rain and fall when their ground is gone.
					</p>
				</Part>
				<Part name="On this machine">
					<Readings
						items={[
							["One second of forest", "cost", "—"],
							["Picture", "frames", "—"],
						]}
					/>
				</Part>
				<Part name="Good to know">
					<List
						items={[
							"Ferns, herbs, bushes, dead wood, pebbles below 16 cm, ripples, foam and the trees outside the square are drawn. The simulation does not know them.",
							"A falling tree is a stiff rod. It does not break, float or push its neighbours.",
							"The simulation moves each stone as a ball of its weight. Its drawn shape is a scan and does not change how it rolls.",
							"The simulation has one depth and one speed per square metre.",
							"The hills upstream are one number: 0.5 km² that sheds 30% of the rain with a lag of about six minutes. They are not a real place.",
							"The rings of the drops are drawn. The flood is brown where it carries soil. How easily banks give way is set so that a flood changes them within an hour. Most real banks hold longer.",
							"The soil parameters come from tables for sandy loam. They are not calibrated to a real valley.",
							"Air moves in blocks of 8 metres. The wisps of mist inside a block are drawn. The sky and its clouds are a photograph.",
							"The night before the first minute was computed once with the same laws and is stored in the file. How much mist it leaves depends strongly on the size of the blocks and on the damp of the air that day, so it is not a forecast.",
							"Wind bends every stem and fells the ones that it overloads. All trees have the strength of fir, whatever their leaves. How the twigs and the grass flutter around that lean is drawn.",
						]}
					/>
				</Part>
			</>
		),
	},
	{
		file: "world",
		script: "viewer",
		name: "Alpine valley",
		note: "Weather, water and impacts",
		title: "Alpine valley, a weather and water physics playground",
		description:
			"Change wind, rain and heat in one shared world. PhysZ computes the pot, the lake, wet soil, silk, a heavy bag and a steel shot in your browser.",
		canvas: "Interactive alpine campsite. Drag to orbit, scroll to zoom.",
		sources: ["world.ts", "viewer.ts", "plunge.ts"],
		header: (
			<>
				<div className="scene">
					<h1>Alpine valley</h1>
					<State>
						<span id="live" className="case">
							LOADING
						</span>
						<time id="clock" className="case" />
					</State>
				</div>
				<Readings
					className="panel"
					items={[
						["Pot water", "temp", "—"],
						["Lake rise", "level", "—"],
						["Wet cloth", "mass", "—"],
					]}
				/>
			</>
		),
		picks: (
			<>
				<Pick
					id="focus"
					name="Camera"
					options={[
						["Valley overview"],
						["Lakeshore"],
						["Campfire"],
						["Cloth rig"],
						["Training bag"],
						["Sand track"],
					]}
				/>
				<Pick
					id="view"
					name="View"
					options={[["Cinematic"], ["Wireframe"], ["Normals"], ["Contact"]]}
				/>
			</>
		),
		dock: (
			<>
				<div className="row">
					<Act id="play" main>
						Pause
					</Act>
					<Act id="step">Step</Act>
					<Act id="reset">Reset</Act>
					<Act id="replay">Replay</Act>
				</div>
				<div className="dials">
					<Dial
						id="wind"
						name="Wind"
						out="windOut"
						min={-4}
						max={4}
						step={0.25}
						value={1.5}
					/>
					<Dial id="rain" name="Rain" out="rainOut" min={0} max={90} step={5} />
					<Dial
						id="heat"
						name="Pot heat"
						out="heatOut"
						min={0}
						max={5000}
						step={100}
						value={3200}
					/>
				</div>
				<div className="row">
					<Act id="drop">Drop rocks</Act>
					<Act id="throw">Throw shot</Act>
					<Act id="hit">Strike bag</Act>
					<Act id="gust">Wind gust</Act>
					<Act id="light">Light fire</Act>
				</div>
			</>
		),
		about: ({ models, zip }) => (
			<>
				<Part name="About this scene">
					<p>
						One valley, one clock. PhysZ computes the water in the pot, the lake
						and its waves, wetness and runoff on a soil plot, a sheet of silk, a
						heavy bag and a steel shot. You set the wind, the rain and the heat,
						drop rocks, throw the shot or strike the bag. Rain wets the camp and
						can put the fire out. Fire, smoke and steam follow the heat, the
						water lost and the wind. The mountains and trees are drawn by
						Three.js.
					</p>
				</Part>
				<Part name="More readings">
					<Readings
						className="panel"
						items={[
							["Soil surface", "soilOut"],
							["Impacts", "results"],
						]}
					/>
					<Readings items={[["Renderer", "stats"]]} />
				</Part>
				{zip && (
					<Part name="Code and files">
						<div className="row">
							<Button asChild variant="primary">
								<a id="download" href={zip} download>
									Download playground ZIP
								</a>
							</Button>
						</div>
					</Part>
				)}
				<Fold name="3D models" id="models">
					<p>GLB files used by the Three.js demos.</p>
					{models.map(([path, label]) => (
						<a key={path} href={path} download>
							{label}
						</a>
					))}
				</Fold>
				<Fold name="Model limits">
					<h3>Weather and water</h3>
					<List
						items={[
							"Wind and rain are prescribed.",
							"Rain feeds a 100 m² lake, a 40 m² soil plot and a separate 1 m² equivalent cloth collector.",
							"Rain changes the lake volume. PhysZ gives the speed and slant of 2 mm drops, and the rings, jet and beads of one drop on the lake and one on a wet film. Where each drop lands is drawn, except for the lake samples.",
							"Rain on the campfire takes 12 kJ of heat per gram. Above about 37 mm/h the flames go out, after about a minute at 90 mm/h. Then the pot cools until you light the fire again. Shelter under the kettle and drops lost in the flames are left out.",
							"Rain dims the distance by a law measured on optical links.",
							"Lake reflections use linear PhysZ waves with prescribed wind response at 2 m depth. The lake samples the 6 m wave patch at two scales. Caustics use the committed wave slopes.",
							"The pot uses water@2.",
						]}
					/>
					<h3>Ground</h3>
					<List
						items={[
							"Ground shading represents one uncalibrated 40 m² patch with a 2 mm skin. The ground outside the plot repeats the plot mean, and the plot margin blends into static terrain.",
							"Runoff uses a prescribed 4 × 10 m sloping grid feeding the lake. Choose the Runoff plot camera to see local wetting and bed elevation at 0.5 m spacing.",
							"Soil surface reports the plot mean wetness, film depth and outlet flow.",
							"Experimental sediment transfer uses assumed material values.",
						]}
					/>
					<h3>Rocks, sand, bag and cloth</h3>
					<List
						items={[
							"Falling rocks are solved as spheres: free fall, drag, the air cavity and linear waves from it. Foam, lumps, drop count and spin are drawn. The waves do not reflect from the shore.",
							"The sand track shows one uncalibrated PhysZ imprint, cleared on reset or a new throw.",
							"The silk catches the rain that its shape and the slant of the drops bring to it. The air that turns around it is left out. The silk sheet is drawn smoothly through the solved vertices.",
							"The sand, bag and cloth have separate contact domains.",
						]}
					/>
					<h3>Drawn, not simulated</h3>
					<List
						items={[
							"The light, sky, mountains, trees, rocks, grass and the number of rain streaks and splashes are illustrative.",
							"PhysZ gives the average height, heat, speed and drift of flames, smoke and steam. Their tongues, eddies and sparks are drawn. Wind does not shorten the flame or cool the pot.",
							"Rain input closes the cloud over the sky and dims the sun.",
						]}
					/>
					<h3>What the views show</h3>
					<List
						items={[
							"Cinematic fades the last two ticks of lake samples by age and volume.",
							"Contact shows the solved cloth mesh. Blue points on the lake mark the last committed rain samples when available. Each represents a share of the rainfall, not an individual drop.",
						]}
					/>
				</Fold>
			</>
		),
	},
	{
		file: "playground",
		script: "app",
		name: "Campfire",
		note: "Boil a pot and let it cool",
		title: "Campfire, boil and cool a pot of water",
		description:
			"Heat a pot of water, watch it boil down and let it cool. Compare a constant and a temperature-dependent heat capacity in your browser.",
		canvas:
			"Campfire heating a kettle by a lake. Drag to orbit, scroll to zoom.",
		sources: ["app.ts", "renderer.ts"],
		header: (
			<>
				<div className="scene">
					<h1>Campfire</h1>
					<State>
						<span id="status" />
						<time id="clock" />
					</State>
				</div>
				<Readings
					items={[
						["Temperature", "temp"],
						["Water left", "mass"],
						["Net heat", "net"],
					]}
				/>
				<figure>
					<svg
						id="plot"
						viewBox="0 0 300 110"
						preserveAspectRatio="none"
						role="img"
						aria-label="Temperature over simulated time"
					>
						<path
							d="M0 5H300M0 55H300M0 105H300"
							vectorEffect="non-scaling-stroke"
						/>
						<polyline
							id="curve"
							strokeWidth="2.5"
							strokeLinejoin="round"
							vectorEffect="non-scaling-stroke"
						/>
					</svg>
					<figcaption>Last 5 minutes, 0 to 100 °C</figcaption>
				</figure>
			</>
		),
		picks: (
			<Pick
				id="profile"
				name="Heat capacity"
				options={[
					["water@1", "Constant · V1"],
					["water@2", "Variable · V2"],
				]}
			/>
		),
		dock: (
			<>
				<div className="row">
					<Act id="play" main>
						Pause
					</Act>
					<Act id="step">+30 s</Act>
					<Act id="reset">Reset</Act>
					<Pick
						id="speed"
						name="Time scale"
						shown={false}
						value="10"
						options={[
							["1", "1×"],
							["5", "5×"],
							["10", "10×"],
							["60", "60×"],
						]}
					/>
				</div>
				<div className="dials">
					<Dial
						id="power"
						name="Heat into pot"
						out="heat"
						min={0}
						max={5000}
						step={100}
						value={2400}
					/>
					<Dial
						id="amount"
						name="Starting water"
						out="vol"
						min={0.25}
						max={3}
						step={0.25}
						value={1}
					/>
					<Dial id="air" name="Air" out="ambient" min={0} max={40} value={20} />
				</div>
			</>
		),
		about: () => (
			<>
				<Part name="About this scene">
					<p>
						A pot of water over a fire. PhysZ computes its temperature, the
						water left and the net heat as you change the power, the starting
						water and the air. Heat loss is included, and surplus heat at 100 °C
						turns water into steam. Flame, smoke and steam follow columns that
						PhysZ computes from that heat and the water boiled off. Three.js
						draws them.
					</p>
				</Part>
				<Part name="Both models, same inputs">
					<Readings
						items={[
							["V1, constant", "reading0"],
							["V2, variable", "reading1"],
						]}
					/>
					<p>
						Bring the water to a boil, then cut the heat and watch it cool. Both
						models run together until both are dry. Switch between them without
						restarting.
					</p>
				</Part>
				<Part name="How this model works">
					<List
						items={[
							"Water starts at 20 °C under a fixed pressure of 1 atm. Changing the starting water restarts the run. Reset keeps your settings.",
							"Heat loss is 5 W per degree above air temperature. At 100 °C surplus heat evaporates water. Latent heat is 2,256 kJ/kg.",
							"V1 uses 4,184 J/(kg·K).",
							"Experimental V2 uses ten temperature bands based on NIST water properties.",
						]}
					/>
				</Part>
				<Part name="Model limits">
					<List
						items={[
							"No pot inertia, combustion, fluid flow or evaporation below boiling.",
							"The fire is assumed to pass 14.5% of its heat to the pot. The flame shows the rest.",
							"Flames move in real time when the simulation runs faster. The kettle hides the water.",
						]}
					/>
				</Part>
			</>
		),
	},
	{
		file: "elements",
		script: "elements",
		name: "Fire and water",
		note: "Energy up close",
		title: "Fire and water, energy up close",
		description:
			"Feed a fire with prescribed power or heat a small sample of water, and read the energy and temperature that PhysZ computes in your browser.",
		canvas:
			"Campfire or a pot of water by a lake. Drag to orbit, scroll to zoom.",
		sources: ["elements.ts", "renderer.ts", "pot.ts"],
		header: (
			<>
				<div className="scene">
					<h1 id="title">Fire</h1>
					<State>
						<span>Simulated time</span>
						<time id="elapsed" />
					</State>
				</div>
				<Readings
					names={["left", "right"]}
					items={[
						["", "first"],
						["", "second"],
					]}
				/>
			</>
		),
		picks: (
			<>
				{/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be a flex row in every browser */}
				<div className="gz-toggle-group" role="group" aria-label="Scene">
					<Toggle id="fire" defaultPressed>
						Fire
					</Toggle>
					<Toggle id="water">Water</Toggle>
				</div>
				<Pick
					id="model"
					name="Heat capacity"
					row="modelRow"
					hidden
					options={[
						["water@1", "Constant · V1"],
						["water@2", "Variable · V2"],
					]}
				/>
			</>
		),
		dock: (
			<>
				<div className="row">
					<Act id="play" main>
						Pause
					</Act>
					<Act id="reset">Reset</Act>
					<Pick
						id="speed"
						name="Simulation speed"
						shown={false}
						options={[
							["1", "1×"],
							["10", "10×"],
							["60", "60×"],
						]}
					/>
				</div>
				<div className="dials">
					<Dial
						id="power"
						name="Thermal power"
						out="watts"
						min={0}
						max={5000}
						step={100}
					/>
					<Dial
						id="amount"
						row="amountRow"
						name="Initial mass"
						out="kg"
						min={0.25}
						max={3}
						step={0.25}
					/>
					<Dial id="wind" name="Wind" out="level" min={0} max={3} step={0.1} />
				</div>
			</>
		),
		about: () => (
			<>
				<Part name="About this scene">
					<p>
						Two small energy scenes. Fire adds up the power you prescribe and
						reports the energy delivered. Water heats a small sample, evaporates
						it and lets it cool. Flame, smoke and steam follow time-averaged
						columns that PhysZ computes. The eddies in them are drawn and do not
						predict flow.
					</p>
				</Part>
				<Part name="What you see">
					<ul id="description" />
				</Part>
				<Part name="Controls">
					<List
						items={[
							"Fire and Water each keep their own settings and readings while you look at the other.",
							"Reset keeps the current settings.",
							"Wind bends flame, smoke and steam. It does not change the readings.",
							"Flames move in real time when the simulation runs faster.",
							"Thermal reference at 1 atm.",
						]}
					/>
				</Part>
			</>
		),
	},
	{
		file: "cloth",
		script: "cloth",
		name: "Cloth",
		note: "A silk gown, a panel and a cape",
		title: "Cloth simulation with cotton, silk, denim and leather",
		description:
			"Turn a silk gown, hang a panel or a cape, change the wind, add water and replay the run. PhysZ solves the fabric at 60 steps per second in your browser.",
		canvas: "Fabric simulation",
		sources: ["cloth.ts", "gown.ts", "drape.ts"],
		header: (
			<>
				<div className="scene">
					<h1 id="title">Gown on a turntable</h1>
					<State>
						<span id="live" className="case">
							LOADING
						</span>
						<time id="tick" className="case" />
					</State>
				</div>
				<Readings
					items={[
						["Largest strain", "strain", "—"],
						["Wet mass", "mass", "—"],
					]}
				/>
			</>
		),
		picks: (
			<>
				<Pick
					id="pattern"
					name="Shape"
					options={[
						["gown", "Gown"],
						["panel", "Panel"],
						["cape", "Cape"],
					]}
				/>
				<Pick
					id="material"
					name="Fabric"
					value="silk"
					options={[
						["cotton", "Cotton"],
						["silk", "Silk"],
						["denim", "Denim"],
						["leather", "Leather"],
					]}
				/>
				<Pick
					id="pins"
					name="Hung by"
					options={[
						["Both", "Corners"],
						["Left only", "One corner"],
						["Top edge"],
					]}
				/>
			</>
		),
		dock: (
			<>
				<div className="row">
					<Act id="play" main>
						Play
					</Act>
					<Act id="step">Step</Act>
					<Act id="reset">Reset</Act>
					<Act id="replay">Replay</Act>
				</div>
				<div className="dials">
					<Dial
						id="wind"
						name="Wind"
						out="speed"
						min={-4}
						max={4}
						step={0.25}
						value={1.5}
					/>
					<Dial
						id="gravity"
						name="Gravity"
						out="acceleration"
						min={0}
						max={15}
						step={0.01}
					/>
				</div>
				<div className="row switches">
					<Act id="wet">Add 20 g water</Act>
					<Check id="wire" name="Show mesh" />
				</div>
			</>
		),
		about: () => (
			<>
				<Part name="About this scene">
					<p>
						A sheet of fabric on a wooden frame. PhysZ solves its shape, strain
						and wet mass at 60 steps per second for cotton, silk, denim or
						leather. You choose the shape, the hanging points, wind and gravity,
						and add water. The weave, light and meadow are drawn by Three.js.
					</p>
				</Part>
				<Part name="Solver readings">
					<Readings items={[["Vertices", "count"]]} />
					<p id="status" />
				</Part>
				<Part name="Good to know">
					<List
						items={[
							"Fabric presets are illustrative.",
							"Changing the shape, fabric, hanging points or gravity resets the cloth.",
							"Replay repeats the recorded inputs at 60 Hz.",
							"Contact is solved at particles, with 3 substeps per tick.",
						]}
					/>
				</Part>
			</>
		),
	},
	{
		file: "throw",
		script: "throw",
		name: "Shot put",
		note: "Three attempts into sand",
		title: "Shot put, a throw into sand",
		description:
			"Set the angle, hold to charge and throw a 7.26 kg steel shot into loose or packed sand. PhysZ computes flight, impact and rolling.",
		canvas: "Shot put sector with a sand landing strip",
		sources: ["throw.ts", "pose.ts"],
		header: (
			<>
				<div className="scene">
					<h1>Shot put</h1>
					<State>
						<span id="round">Attempt 1 of 3</span>
						<span id="phase">Loading</span>
					</State>
				</div>
				<div className="score">
					<p id="reading" className="result" aria-live="polite">
						—
					</p>
					<p id="stats" />
				</div>
				<Readings
					items={[
						["Best", "score", "—"],
						["Attempts", "log", "—"],
					]}
				/>
			</>
		),
		picks: (
			<>
				<Pick
					id="surface"
					name="Sand"
					options={[
						["loose", "Loose sand"],
						["firm", "Packed sand"],
					]}
				/>
				<Act id="view">Camera: follow</Act>
			</>
		),
		dockName: "Throw controls",
		dock: (
			<>
				<div className="row">
					<Button id="action" type="button" className="hold" disabled>
						Loading
					</Button>
					<Act id="restart">Restart</Act>
				</div>
				<div className="dials">
					<Dial
						id="angle"
						name="Angle"
						out="degrees"
						first="42°"
						min={10}
						max={80}
						value={42}
					/>
					<div className="dial">
						<span>Power</span>
						<output id="power" aria-live="off">
							0%
						</output>
						<div id="track">
							<i id="needle" />
						</div>
					</div>
				</div>
				<div className="switches">
					<Check id="overlays" name="Path" />
					<Check id="dent" name="Dent" on />
					<Check id="slow" name="Slow motion" />
				</div>
			</>
		),
		about: () => (
			<>
				<Part name="About this scene">
					<p>
						Three attempts with a 7.26 kg steel shot. PhysZ follows it at 120
						steps per second through flight, impact, sliding and rolling until
						it rests, and keeps the dent it leaves in the sand. Wind and drag
						are left out. The field and the mountains are drawn by Three.js.
					</p>
				</Part>
				<Part name="How to throw">
					<List
						items={[
							"Hold the button or the space bar to build power, then let go.",
							"Let go in the green part for a long throw. Entering the red part is a foul and costs the attempt.",
							"Escape cancels a charge.",
							"Slow motion runs at quarter speed.",
						]}
					/>
				</Part>
				<Part name="Model limits">
					<List
						items={[
							"A uniform 7.26 kg steel sphere advances at 120 Hz. The solver excludes wind and drag.",
							"Distance is scored at the first contact, marked by the orange ring.",
							"Sand values are illustrative. The dent is an estimate from the first impact. Individual grains are not simulated.",
							"The contact solver assumes a flat plane. Later rolls do not displace sand.",
						]}
					/>
				</Part>
			</>
		),
	},
	{
		file: "boxing",
		script: "boxing",
		name: "Heavy bag",
		note: "Punch it and watch it swing",
		title: "Heavy bag, punch it and watch it swing",
		description:
			"Choose the impulse, height and offset, then punch a 35 or 55 kg heavy bag. PhysZ computes swing, twist and dent in your browser.",
		canvas: "Heavy bag hanging in a basement gym",
		sources: ["boxing.ts"],
		header: (
			<>
				<div className="scene">
					<h1>Heavy bag</h1>
				</div>
				<div className="score">
					<p className="result">
						<span id="peak">0.0 mm</span> <small>deepest dent</small>
					</p>
					<p id="read" />
				</div>
				<Readings items={[["Swing", "score", "0.0°"]]} />
			</>
		),
		picks: (
			<Pick
				id="mass"
				name="Bag"
				options={[
					["35", "35 kg"],
					["55", "55 kg"],
				]}
			/>
		),
		dockName: "Punch controls",
		dock: (
			<>
				<div className="row">
					<Button id="action" type="button" className="hold" disabled>
						Punch
					</Button>
					<Act id="restart">Reset</Act>
				</div>
				<div className="dials">
					<Dial
						id="force"
						name="Impulse"
						out="value"
						first="36"
						unit="N·s"
						min={8}
						max={60}
						value={36}
					/>
					<Dial
						id="height"
						name="Height"
						note="low to high"
						min={-148}
						max={-92}
						value={-120}
					/>
					<Dial
						id="offset"
						name="Off centre"
						out="side"
						first="4"
						unit="cm"
						min={-9}
						max={9}
						value={4}
					/>
				</div>
				<div className="switches">
					<Check id="trace" name="Path" />
					<Check id="skin" name="Dent" on />
					<Check id="slow" name="Slow motion" />
				</div>
			</>
		),
		about: () => (
			<>
				<Part name="About this scene">
					<p>
						A heavy bag on a swivel. PhysZ computes its swing, its twist and the
						local dent at 240 steps per second after a punch of your choice. The
						bag is a uniform cylinder of 35 or 55 kg. The gym, the glove and the
						steel ram that carries it are drawn by Three.js. They only show the
						strike you set.
					</p>
				</Part>
				<Part name="How to punch">
					<List
						items={[
							"Set the impulse and where it lands, then press Punch or the space bar.",
							"Changing the bag mass resets the bag.",
							"Slow motion runs at quarter speed.",
						]}
					/>
				</Part>
				<Part name="Model limits">
					<List
						items={[
							"The bag is a uniform cylinder on a swivel. Swing, twist and a local dent advance at 240 Hz.",
							"Leather, compressed fabric and steel values are illustrative.",
							"The glove shows the prescribed strike. Glove collisions are not simulated.",
							"The suspension moves as one rigid assembly. Repeated strikes reuse one compression mode at the latest contact.",
						]}
					/>
				</Part>
			</>
		),
	},
	{
		file: "firefighter",
		script: "firefighter",
		built: true,
		name: "First Due",
		note: "Firefighting game",
		title: "First Due, a firefighting game with real hose and fire physics",
		description:
			"Fight fires in a lake cabin and a dead-end alley. Aim the hose, send crews and rescue everyone in time. PhysZ computes the fire and the water in your browser.",
		canvas:
			"Burning building seen by the first fire crew. Point to aim, hold to spray.",
		sources: [
			"firefighter.ts",
			"brigade.ts",
			"yard.ts",
			"stream.ts",
			"rinse.ts",
			"lakeside.ts",
			"cabin.ts",
			"night.ts",
			"alley.ts",
		],
		header: (
			<>
				<div className="scene">
					<h1>First Due</h1>
					<State>
						<span id="case">Loading</span>
					</State>
				</div>
				<Readings
					items={[
						["Time left", "time", "—"],
						["Rescued", "saved", "—"],
						["Fires", "fires", "—"],
						["Water", "water", "—"],
						["Money", "purse", "—"],
						["Reputation", "renown", "—"],
					]}
				/>
			</>
		),
		picks: <Check id="sound" name="Sound" />,
		dockName: "Fire crew controls",
		dock: (
			<>
				<div className="row">
					<Button id="spray" type="button" className="hold">
						Hold to spray
					</Button>
					<Act id="near">Forward</Act>
					<Act id="back">Back</Act>
					<Act id="play">Pause</Act>
					<Act id="restart">Restart</Act>
					<Act id="base">Station</Act>
				</div>
				<p id="tip" aria-live="polite" />
			</>
		),
		over: (
			<>
				<div id="marks">
					<i id="ring" />
					{[0, 1, 2, 3, 4].map((i) => (
						<button key={i} type="button" hidden />
					))}
				</div>
				<p id="line" aria-live="polite" />
				<button id="skip" type="button" hidden>
					Skip
				</button>
				<Button id="go" type="button" hidden>
					Answer the call
				</Button>
				<section id="station" aria-label="Fire station" hidden>
					<div id="result" hidden>
						<h2 id="verdict">Result</h2>
						<p id="tally" />
						<div className="row">
							<Act id="onward" main>
								Next call
							</Act>
							<Act id="again">Try again</Act>
						</div>
					</div>
					<div className="desk">
						<div>
							<h2>Calls</h2>
							<ol className="calls">
								{calls.map(({ id, name, brief, limit, pay }) => (
									<li key={id}>
										<button id={`call-${id}`} type="button" disabled>
											<i id={`shot-${id}`} />
											<b>{name}</b>
											<span id={`stars-${id}`} className="stars" />
											<span>{brief}</span>
											<span>
												{Math.floor(limit / 60)}:
												{String(limit % 60).padStart(2, "0")} · from $
												{pay.toLocaleString("en-US")}
											</span>
										</button>
									</li>
								))}
							</ol>
						</div>
						<div>
							<h2>
								Equipment
								<span>
									<b id="money" /> · <b id="fame" /> reputation
								</span>
							</h2>
							<ul className="gear">
								{items.map((item) => (
									<li key={item}>
										<img id={`photo-${item}`} alt="" />
										<b>{gear[item].name}</b>
										<span>{gear[item].does}</span>
										<span id={`step-${item}`} className="has" />
										<Act id={`buy-${item}`}>Buy</Act>
									</li>
								))}
							</ul>
						</div>
					</div>
				</section>
			</>
		),
		about: () => (
			<>
				<Part name="About this game">
					<p>
						You are first at the scene. Put the fire out and bring everyone home
						before the time is up. PhysZ computes how the fire spreads by
						radiation, contact and wind, how much heat each person feels, how
						pressure is lost in the hose, how far the water flies and how much
						heat it takes away.
					</p>
				</Part>
				<Part name="How to play">
					<List
						items={[
							"Point to aim. Hold the mouse, a finger or the space bar to spray. W, A, S and D walk. Arrow keys aim too.",
							"Press a person's label, or its number key, to send a crew. The crew waits while the heat is above what its suit takes: cool the fire beside them first.",
							"Everyone out and every fire out in time wins the call. It pays money and reputation. Stars count for speed and for what did not burn.",
							"Reputation opens the next call. Money buys equipment. Both are stored only in this browser.",
						]}
					/>
				</Part>
				<Part name="Computed by PhysZ">
					<List
						items={[
							"Fire: up to 64 pieces of fuel exchange radiant heat, touch each other with their flames and light up after a time measured on wood in a cone calorimeter.",
							"Water: friction in the hose, speed at the nozzle, the arc with drag and wind, tank and supply. The stream ends on the first surface it meets. PhysZ splits it there into water that stays, runs down or soaks in and water that splatters back. What lands on fuel cools it and turns to steam.",
							"Flame height, lean, and the rise and spread of smoke follow measured laws for fire plumes.",
						]}
					/>
				</Part>
				<Part name="Model limits">
					<List
						items={[
							"Heat content, peak release and growth of each window, roof or tree are authored for play. They are not measurements of a real building.",
							"Rooms, doors, oxygen, flying embers, collapse and toxic smoke are left out. In their place the game lights the nearest dry opening every 7 to 40 seconds while anything burns.",
							"The share that splatters off a wall was measured on much smaller jets. Where the stream breaks up and the size of its drops are drawn.",
							"The tank refills from a hydrant at a fixed rate. The hose is straight and level.",
							"The walls do not stop heat radiation between two fires.",
							"Do not use this game to train or plan for a real fire.",
						]}
					/>
				</Part>
				<Part name="Drawn, not simulated">
					<List
						items={[
							"The cabin stands in the lake valley of the World page. Its logs, shakes and stones are 3D parts with scanned surfaces. They char, glow and darken where PhysZ says that something burns or is wet.",
							"The alley is an invented place. Its walls, shutters, balconies and wires are 3D parts with scanned surfaces, and the wet ground mirrors them.",
							"Eddies in flames and smoke, their way around the porch roof, spray, the splash on a surface, foam on the lake, embers and light are drawn. The opening shows the same simulated fire, sped up.",
							"Two of the five calls are open, the cabin and the alley. The pictures of the other three on their cards were generated with an image model.",
							"People and crew are 3D bodies from Google GNM with invented faces and clothes. No real person is shown.",
						]}
					/>
				</Part>
			</>
		),
	},
];

const github = "https://github.com/Snapfzz/physz";
const products = [
	["/physz", "PhysZ", "Physics framework"],
	["/hrlwm", "HRLWM", "Historical world models"],
];
/** One menu of the bar. It opens without any script. */
function Menu(props: { id: string; name: string; children: ReactNode }) {
	const { id, name, children } = props;
	return (
		<div>
			<Button type="button" variant="ghost" popoverTarget={id}>
				{name}
				<ChevronGlyph />
			</Button>
			<div id={id} popover="auto" className="gz-popover" data-name={name}>
				{children}
			</div>
		</div>
	);
}
/** The bar of every page on snapfzz.com. The landing site takes it from dist. */
export const Nav = ({ version, page }: { version: string; page?: string }) => (
	<nav
		id="site"
		className="plate"
		aria-label="Site"
		data-material="business"
		data-palette="black"
	>
		<a className="home" href="/">
			<svg viewBox="122 82 278 376" aria-hidden="true">
				<path fill="#ff8a1f" d="M290 110 150 270h100l-40 160 160-200H260Z" />
			</svg>
			Snapfzz
		</a>
		<Version version={version} />
		<Button
			type="button"
			variant="outline"
			className="more"
			popoverTarget="menu"
		>
			Menu
		</Button>
		<div id="menu" popover="auto">
			<Menu id="products-menu" name="Products">
				{products.map(([path, name, note]) => (
					<a key={path} href={path}>
						<b>{name}</b>
						<span>{note}</span>
					</a>
				))}
			</Menu>
			<Button asChild variant="ghost">
				<a href="/forest" aria-current={page === "forest" ? "page" : undefined}>
					Forest
				</a>
			</Button>
			{[
				["scenes", "Mini playgrounds", false] as const,
				["built", "Built with PhysZ", true] as const,
			].map(([id, title, built]) => (
				<Menu key={id} id={id} name={title}>
					{pages
						.filter(
							(item) => Boolean(item.built) === built && item.file !== "forest",
						)
						.map(({ file, name, note }) => (
							<a
								key={file}
								href={`/${file}`}
								aria-current={file === page ? "page" : undefined}
							>
								<i className={`still-${file}`} />
								<b>{name}</b>
								<span>{note}</span>
							</a>
						))}
				</Menu>
			))}
			{[
				["/#docs", "Docs"],
				["/#download", "Download"],
				[github, "GitHub"],
			].map(([path, name]) => (
				<Button key={path} asChild variant="ghost">
					<a href={path}>{name}</a>
				</Button>
			))}
		</div>
	</nav>
);

export function Scene({ page, parts }: { page: Page; parts: Parts }) {
	const { version, zip, sdk, bytes } = parts;
	return (
		<>
			<Nav version={version} page={page.file} />
			<main>
				<article className={`still-${page.file}`} aria-busy="true">
					<canvas aria-label={page.canvas} />
					{page.over}
				</article>
				{/* It shows before any script arrives. loading.ts drives it. */}
				<Card id="loading" className="plate" data-bytes={bytes}>
					<p id="progress" aria-live="polite">
						Loading the program
					</p>
					<Progress size="sm" pending aria-labelledby="progress" />
					<p className="bytes" aria-hidden="true" />
					<Alert variant="destructive" />
					<Button id="retry" type="button">
						Try again
					</Button>
				</Card>
				<header className="plate">
					{page.header}
					<Alert variant="destructive" id="error" />
				</header>
				<div className="plate tools">
					<div className="picks" inert>
						{page.picks}
					</div>
					<div className="open">
						<Act id="audit">Code</Act>
						<Button
							id="details"
							type="button"
							variant="outline"
							aria-controls="about"
							aria-expanded="false"
						>
							Details
						</Button>
					</div>
				</div>
				<section
					className="plate dock"
					aria-label={page.dockName ?? "Simulation controls"}
					inert
				>
					{page.dock}
				</section>
				<Inspector id="about" className="plate" aria-label="Details" hidden>
					<div className="brand">
						<span>Details</span>
						<Button id="close" type="button" variant="outline" size="sm">
							Close
						</Button>
					</div>
					{page.about(parts)}
					<Part name="About PhysZ">
						<p>
							Version {version}, experimental. Physics in Rust and WebAssembly,
							drawn with Three.js.
						</p>
						<p>
							<a href={github}>Source code</a>, Apache-2.0.{" "}
							<a href="/world#models">3D models</a>
						</p>
						{zip && (
							<p>
								Run it yourself:{" "}
								<a href={zip} download>
									playground ZIP
								</a>
								, every scene without a server, or the{" "}
								<a href={sdk} download>
									SDK package
								</a>
								, JavaScript and WebAssembly.
							</p>
						)}
						<p>
							Scans and skies by Poly Haven, CC0. Mannequin from GNM Body by
							Google, Apache-2.0.{" "}
							<a href="assets/SOURCES.json">Sources and authors</a>
						</p>
						<p>
							Interface: Goozz UI, MIT. Typeface Goozz Sans, SIL Open Font
							License. <a href="assets/OFL-GoozzSans.txt">Licence</a>
						</p>
					</Part>
				</Inspector>
			</main>
		</>
	);
}
