# 2026-12-22 · Every button must be seen working

Applies to each action on a playground page: Drop rocks, Throw shot, Strike bag,
Wind gust.

The owner pressed Drop rocks and nothing visible happened. Three causes:

- Rocks were released 0.25 m above the water, so there was no fall to see.
- The solver had its own flat bed at -2.25 m. The scene had been redrawn with
  the ground 0.2 m under the water there, so rocks sank through it and vanished.
- The solved surface was never drawn. Waves existed in the state only.

Every check passed, because each one read the state and none looked at the lake
after the click.

Now [terrain.ts](../../packages/playground/terrain.ts) is the one source of the
ground. The scene draws it and the solver takes its depth from it.
[valley-rain.ts](../../benchmarks/valley-rain.ts) requires a fall, contact, a
wave and rest on that ground.

The same day the owner saw rain that never landed, a fire that burned on in a
downpour and dry ground around it. The lake and the soil received the water, and
nothing else in the picture did. An input must act on everything drawn that it
would touch. For each slider, list the objects in view and what should change on
each. Look at light, heavy and after states, because the first steam looked right
from afar and hid the whole camera up close.

On 2026-12-23 the owner found the hose of First Due unreal. The stream was only checked
on burning cells, so nobody saw that it passed through walls and left the ground dry.
Once it met surfaces, it still looked like fog, because it shared the smoke's layer:
70% of the size of the picture and averaged over nine pixels. A later change let wet
flames shrink until a burning fire could not be seen, and the scripted player lost.

Prevention:

- Spray the wall, the roof, the porch floor, the ground, the lake and a fire. Look at
  frames 1/30 s apart, then after 10 s.
- Draw water, drops and other sharp things at full size. Only smoke belongs in the
  small layer.
- Follow every walking figure from start to end with frames 0.1 s apart. On 2026-12-24
  the crew of First Due walked through a wall and lifted a person from 1.8 m away.
  Their route needs points at the door and beside the person.
- Look at people from behind and in fire light. A brown sweater read as bare skin.
- Drive a held clock at 1/60 s. At 1/30 s the page lowers its own resolution, and
  the pictures look softer than play.
- Whatever still counts in the rules must stay visible. Let the scripted player, which
  only sees the picture, win three times.

- After a change to a scene, press every action and look at frames before,
  during and after it.
- A solver takes its geometry from what is drawn. A second number for the same
  surface is a defect.
- A quad that turns with the motion can face away and vanish. It gives no error.
- Blended waves need a depth pass first, or the far wall shows through.

See [photoreal-pages.md](photoreal-pages.md).

On 2026-12-24 a player that only sees the picture showed what our own checks had missed in
the alley of First Due: the tip for a short stream named three purchases and not that
one can walk closer, a phone had no way to walk, and fires behind the player
were only a number. Read what a losing player was looking at before blaming the player.
