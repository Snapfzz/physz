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

Prevention:

- After a change to a scene, press every action and look at frames before,
  during and after it.
- A solver takes its geometry from what is drawn. A second number for the same
  surface is a defect.
- A quad that turns with the motion can face away and vanish. It gives no error.
- Blended waves need a depth pass first, or the far wall shows through.

See [photoreal-pages.md](photoreal-pages.md).
