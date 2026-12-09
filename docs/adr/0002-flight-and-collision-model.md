---
status: accepted
---

# Tap-Impulse Rig Flight, Vulnerable Sling, and Player-Kite-Only Slicing

We pivoted the Rig from continuous hold-to-climb to discrete tap-to-flap input (fixed upward velocity reset on press, ignoring held key-repeat) paired with a damped, angle-capped trailing pendulum for the Pygmy Hog. We also made the Sling physically vulnerable to hazards, kept intact Target Kite bodies lethal, restricted Slicing exclusively to the Player Kite, and paired a soft non-lethal Wind Ceiling with occasional lethal Thunder Clouds.

## Considered Options

- **Hold-to-climb vs. additive tap impulse vs. fixed-velocity tap reset**: Hold-to-climb softened the snappy recovery needed for tight dives, and additive impulses made steep-dive recovery inconsistent. A fixed upward velocity reset on discrete press (*Flappy Bird* / Chrome Dino feel) gives instant booth readability and predictable dive-and-recover arcs.
- **Pass-through Sling vs. vulnerable Sling**: A pass-through Sling would simplify hit detection, but contradicts the *Patang* fantasy that razor strings cut strings and removes the core spatial puzzle of swinging the Pygmy Hog clear of hazards.
- **Rig-wide or Hog-only Slicing vs. Player-Kite-only Slicing**: Allowing the Sling or Pygmy Hog to Slice Target Manjas would grant accidental cuts while flying safely high. Requiring the Player Kite to cross the Target Manja forces deliberate dives that bring the trailing Pygmy Hog closer to the Rooftops.
- **Lethal top border vs. soft Wind Ceiling + Thunder Clouds**: A permanently lethal top border punishes rapid-tap booth newcomers unfairly, whereas a soft Wind Ceiling with scrolling Thunder Clouds preserves approachability while preventing ceiling camping.

## Consequences

- The upcoming physics prototype must tune tap upward velocity, gravity, angular damping, and maximum trailing angle together so the Pygmy Hog never whips above the Player Kite and cleanly tucks upward during rapid taps.
- Collision geometry for the Sling should support a forgiving inner hitbox margin during prototyping so the vulnerable cord feels fair rather than pixel-punishing.
- Severing a Target Manja must convert the Target Kite and its Manja into a harmless Severed Kite on the exact Slice frame, with no global invulnerability against neighboring hazards.
- Level spawning must telegraph rooftop-launching Rival Kites clearly on the Rooftops before ascent so low-diving players are never blindsided from below.
