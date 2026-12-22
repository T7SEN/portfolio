import {
  Fn,
  If,
  abs,
  cos,
  float,
  fract,
  instanceIndex,
  int,
  ivec2,
  max,
  min,
  mix,
  normalize,
  sin,
  smoothstep,
  sqrt,
  step,
  textureLoad,
  uniform,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import {
  DataTexture,
  FloatType,
  NearestFilter,
  RGBAFormat,
  Vector2,
  type Node,
} from "three/webgpu";

import {
  CARRY_KIND,
  CARRY_TRAITS,
  CENTRE_NEAR,
  DOT_CARRY_LIGHT,
  GATHER_ARC,
  GATHER_ARC_SPAN,
  GATHER_DELAY_DOT_FROM,
  GATHER_DELAY_DOT_TO,
  GATHER_DELAY_SEEN,
  GATHER_EDGE_MAX,
  GATHER_EDGE_MIN,
  GATHER_FADE_IN,
  GATHER_RAMP,
  GATHER_RATE,
  GATHER_TURN,
  PICTURE_SHARE,
  REFORM_ARC,
  REFORM_ARC_SPAN,
  REFORM_BURST,
  REFORM_BURST_MAX_PX,
  REFORM_BURST_MIN_PX,
  REFORM_BURST_SLOW,
  REFORM_DELAY,
  REFORM_DRIFT_FADE,
  REFORM_DRIFT_SLOW,
  REFORM_LIGHT_LAND,
  REFORM_RAMP,
  REFORM_RATE,
  REFORM_UP,
  SCATTER_SPREAD_MAX,
  SCATTER_SPREAD_MIN,
  SCATTER_START,
  SCATTER_TURN,
  TARGET_CAPACITY,
  TARGET_ROWS,
  TARGET_WIDTH,
  TITLE_SHARE,
  type CarryMoment,
} from "./carry";

// The carry in TSL. carry.ts holds the same rules as plain numbers, tested in
// Node; nothing compares the two but the headed runs, so a rule changed here
// changes there too. The compute node calls step() and edge() for its own particle only,
// and the field's vertex stage calls look(): no storage buffer is added, no
// other particle is read or written, and the targets are a read-only float
// texture read with textureLoad, as the shape atlas is, so WebGL2 runs it
// through transform feedback exactly as WebGPU runs it (REQ-ENG-05).

const TAU = 2 * Math.PI;
// A re-formed point sits on the focus plane with as little depth as a
// formed shape (simulation.ts SHAPE_DEPTH), so it lands where the page's
// letters are.
const POINT_DEPTH = 0.04;

/** One of the particle's own numbers for the carry (carry.ts CARRY_TRAITS). */
function traitOf(
  mixes: readonly [number, number, number],
  seed: Node<"vec3">,
): Node<"float"> {
  return fract(
    seed.x.mul(mixes[0]).add(seed.y.mul(mixes[1])).add(seed.z.mul(mixes[2])),
  );
}

/** The texture a re-form's targets are packed into (carry.ts packTargets). */
function targetTexture(): DataTexture {
  const texture = new DataTexture(
    new Float32Array(TARGET_CAPACITY * 4),
    TARGET_WIDTH,
    TARGET_ROWS,
    RGBAFormat,
    FloatType,
  );
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export function createCarryNodes(
  frame: Node<"vec2">,
  focusZ: Node<"float">,
  cameraDistance: number,
) {
  // The move as the runtime sets it on each step (carry.ts carryMoment).
  const kind = uniform(0);
  const clock = uniform(0);
  const length = uniform(1);
  // 1 for the move's first step only: the scatter's start speed and the
  // burst's kick are given then.
  const first = uniform(0);
  // 1 for a gather's first step when it starts from beyond the edges.
  const seat = uniform(0);
  const centre = uniform(new Vector2());
  // How far a scatter flies at a spread of 1, in world units at the focus
  // plane, and world units in one CSS pixel there, for the burst.
  const far = uniform(1);
  const pixel = uniform(0.01);
  const light = uniform(1);
  const fade = uniform(1);
  // How much of its shape's outline a particle still has: a rim cell is
  // white, and a shape that flies apart has no rim (carry.ts, frame).
  const outline = uniform(1);
  const titleCount = uniform(0);
  const pictureCount = uniform(0);
  const titleLight = uniform(1);
  const pictureLight = uniform(1);
  const targets = targetTexture();

  const isKind = (value: number) =>
    float(1).sub(step(0.5, abs(kind.sub(value))));
  const isScatter = isKind(CARRY_KIND.scatter);
  const isReform = isKind(CARRY_KIND.reform);
  const isGather = isKind(CARRY_KIND.gather);
  /** Scatter, re-form, gather or held: the carry has the particles. */
  const on = step(CARRY_KIND.scatter - 0.5, kind);
  /** While one moves (not held), every particle is drawn, the dot's own too. */
  const shown = on.mul(float(1).sub(step(CARRY_KIND.held - 0.5, kind)));

  /** The particle's own numbers, built where they are used. */
  const traitsOf = (seed: Node<"vec3">) => ({
    pick: traitOf(CARRY_TRAITS.pick, seed),
    delay: traitOf(CARRY_TRAITS.delay, seed),
    speed: traitOf(CARRY_TRAITS.speed, seed),
    turn: traitOf(CARRY_TRAITS.turn, seed).mul(2).sub(1),
    arc: traitOf(CARRY_TRAITS.arc, seed).mul(2).sub(1),
    kick: traitOf(CARRY_TRAITS.kick, seed),
    jitter: vec2(
      traitOf(CARRY_TRAITS.jitterX, seed),
      traitOf(CARRY_TRAITS.jitterY, seed),
    )
      .mul(2)
      .sub(1),
  });

  /** carry.ts targetClass: 1 for the title, the picture, or any point. */
  const classesOf = (pick: Node<"float">) => {
    const title = float(1)
      .sub(step(TITLE_SHARE, pick))
      .mul(step(0.5, titleCount));
    const picture = step(TITLE_SHARE, pick)
      .mul(float(1).sub(step(TITLE_SHARE + PICTURE_SHARE, pick)))
      .mul(step(0.5, pictureCount));
    return { title, picture, any: title.add(picture) };
  };

  /** carry.ts reformStart and gatherStart, in seconds. */
  const reformStartOf = (delay: Node<"float">) =>
    delay.mul(REFORM_DELAY).add(REFORM_BURST).mul(length);
  const gatherStartOf = (delay: Node<"float">, inDot: Node<"float">) =>
    mix(
      delay.mul(GATHER_DELAY_SEEN),
      delay
        .mul(GATHER_DELAY_DOT_TO - GATHER_DELAY_DOT_FROM)
        .add(GATHER_DELAY_DOT_FROM),
      inDot,
    ).mul(length);

  /** carry.ts bow. */
  const bowOf = (since: Node<"float">, span: Node<"float">) => {
    const share = since.div(span.max(1e-3)).clamp(0, 1);
    return share.mul(share.oneMinus()).mul(4);
  };

  /** How many times its world distance a particle at this depth shows. */
  const depthOf = (z: Node<"float">) =>
    float(cameraDistance).add(focusZ).sub(z).div(cameraDistance);

  /**
   * carry.ts outwardFrom, on the focus plane: a place near the centre leans
   * to the particle's own way out, at its own angle.
   */
  const outwardOf = (
    place: Node<"vec2">,
    ownAngle: Node<"float">,
    turn: Node<"float">,
  ) => {
    const own = vec2(cos(ownAngle), sin(ownAngle));
    const offset = place.sub(centre);
    const distance = offset.length();
    const near = smoothstep(0, CENTRE_NEAR, distance).oneMinus();
    const way = normalize(
      offset
        .div(distance.max(1e-6))
        .mul(near.oneMinus())
        .add(own.mul(near.add(1e-3))),
    );
    const c = cos(turn);
    const s = sin(turn);
    return vec2(way.x.mul(c).sub(way.y.mul(s)), way.x.mul(s).add(way.y.mul(c)));
  };

  return {
    kind,
    clock,
    length,
    first,
    seat,
    centre,
    far,
    pixel,
    light,
    fade,
    outline,
    titleCount,
    pictureCount,
    titleLight,
    pictureLight,
    targets,
    on,
    shown,

    /**
     * One particle's carried step from where it was (place, speed), with its
     * place in the story (target), whether the hero's dot holds it (inDot)
     * and the step's length. carry.ts stepScatter, stepReform and
     * stepGather; held keeps it where it is. Call it inside the compute
     * node's test of `on`, so a field with no carry pays nothing for it.
     */
    step(input: {
      place: Node<"vec3">;
      speed: Node<"vec3">;
      seed: Node<"vec3">;
      target: Node<"vec3">;
      inDot: Node<"float">;
      seconds: Node<"float">;
    }) {
      const { place, speed, seed, target, inDot, seconds } = input;
      const traits = traitsOf(seed);
      const depth = depthOf(place.z);

      // The scatter: outward from the centre through the particle's place
      // on the screen, at its start speed, then speeding up.
      const outward = outwardOf(
        place.xy.div(depth),
        traits.kick.mul(TAU),
        traits.turn.mul(SCATTER_TURN),
      );
      const distance = far
        .mul(mix(SCATTER_SPREAD_MIN, SCATTER_SPREAD_MAX, sqrt(traits.speed)))
        .mul(depth);
      const startSpeed = distance.mul(SCATTER_START).div(length);
      const accel = distance
        .mul(2 * (1 - SCATTER_START))
        .div(length.mul(length));
      const scatter = vec3(
        mix(speed.xy, outward.mul(startSpeed), first).add(
          outward.mul(accel.mul(seconds)),
        ),
        speed.z.mul(first.oneMinus()),
      );

      // The re-form: the burst's kick on the first step, slowing; from the
      // particle's own start, the flight into its point.
      const classes = classesOf(traits.pick);
      const index = mix(
        float(int(instanceIndex).mod(int(titleCount.max(1)))),
        titleCount.add(float(int(instanceIndex).mod(int(pictureCount.max(1))))),
        classes.picture,
      );
      const at = int(index);
      const texel = textureLoad(
        targets,
        ivec2(at.mod(int(TARGET_WIDTH)), at.div(int(TARGET_WIDTH))),
      );
      const point = vec3(
        texel.xy.add(traits.jitter.mul(texel.zw)).mul(frame),
        focusZ.add(seed.z.mul(POINT_DEPTH)),
      );
      const angle = traits.kick.mul(TAU);
      const kick = vec2(cos(angle), sin(angle).add(REFORM_UP)).mul(
        mix(REFORM_BURST_MIN_PX, REFORM_BURST_MAX_PX, traits.speed)
          .mul(pixel)
          .div(length.mul(REFORM_BURST_SLOW)),
      );
      const slow = mix(
        float(REFORM_DRIFT_SLOW),
        float(REFORM_BURST_SLOW),
        classes.any,
      ).mul(length);
      const damp = max(seconds.div(slow).oneMinus(), 0);
      const burst = vec3(
        mix(speed.xy, kick, first),
        speed.z.mul(first.oneMinus()),
      ).mul(damp);
      const start = reformStartOf(traits.delay);
      const rate = float(REFORM_RATE)
        .div(length)
        .mul(smoothstep(start, start.add(length.mul(REFORM_RAMP)), clock));
      const flying = classes.any.mul(step(start, clock));
      const reform = mix(burst, point.sub(place).mul(rate), flying);

      // The gather: still until its own start, then into its place, the
      // pull eased in.
      const gatherStart = gatherStartOf(traits.delay, inDot);
      const gatherRate = float(GATHER_RATE)
        .div(length)
        .mul(
          smoothstep(
            gatherStart,
            gatherStart.add(length.mul(GATHER_RAMP)),
            clock,
          ),
        );
      const gather = target.sub(place).mul(gatherRate);

      const velocity = scatter
        .mul(isScatter)
        .add(reform.mul(isReform))
        .add(gather.mul(isGather));
      return { velocity, place: place.add(velocity.mul(seconds)) };
    },

    /**
     * Where a particle starts a gather from beyond the edges (carry.ts
     * edgeStart): on the line from the centre through its place in the
     * story, past the screen's edge, at the depth of that place.
     */
    edge(seed: Node<"vec3">, target: Node<"vec3">) {
      const traits = traitsOf(seed);
      const depth = depthOf(target.z);
      const place = target.xy.div(depth);
      const way = outwardOf(
        place,
        traits.kick.mul(TAU),
        traits.turn.mul(GATHER_TURN),
      );
      const side = step(0, way).mul(2).sub(1);
      const reach = side
        .mul(frame)
        .sub(centre)
        .div(side.mul(max(abs(way), 1e-4)));
      const along = max(
        max(min(reach.x, reach.y), place.sub(centre).length()),
        0,
      ).add(mix(GATHER_EDGE_MIN, GATHER_EDGE_MAX, traits.speed).mul(frame.y));
      return vec3(centre.add(way.mul(along)).mul(depth), target.z);
    },

    /**
     * The carry on one particle as the vertex stage draws it, from its seed,
     * its speed and whether the hero's dot holds it: x, what its own light
     * is multiplied by; y, the light of the point it lands on; z, how far it
     * has taken that light in place of its own; w, how far its flight bows
     * sideways, as a multiple of its speed turned a quarter. (1, 0, 0, 0)
     * while no carry plays, worked out inside a test of `on`, so a field
     * with no carry pays for one comparison a vertex. carry.ts carryLook.
     */
    look(seed: Node<"vec3">, inDot: Node<"float">) {
      return Fn(() => {
        const out = vec4(1, 0, 0, 0).toVar();
        If(on.greaterThan(0.5), () => {
          const traits = traitsOf(seed);
          // The re-form: a particle with a point flies at the moving light and
          // takes its point's light as it lands; one with none fades as it
          // drifts. Its bow grows and goes over the first part of its flight.
          const classes = classesOf(traits.pick);
          const reformSince = clock.sub(reformStartOf(traits.delay));
          const landed = smoothstep(
            0,
            length.mul(REFORM_LIGHT_LAND),
            reformSince,
          ).mul(classes.any);
          const drifting = smoothstep(
            0,
            length.mul(REFORM_DRIFT_FADE),
            reformSince,
          ).oneMinus();
          const reformLight = mix(drifting, float(1), classes.any).mul(light);
          const pointLight = mix(titleLight, pictureLight, classes.picture).mul(
            fade,
          );
          const reformBow = classes.any
            .mul(traits.arc)
            .mul(REFORM_ARC)
            .mul(bowOf(reformSince, length.mul(REFORM_ARC_SPAN)))
            .div(float(REFORM_RATE).div(length));
          // The gather: from the light it starts at to its own, lit as it
          // starts, its flight bowing likewise.
          const gatherSince = clock.sub(gatherStartOf(traits.delay, inDot));
          const gatherLight = mix(
            light,
            float(1),
            smoothstep(0, length.mul(GATHER_FADE_IN), gatherSince),
          );
          const gatherBow = traits.arc
            .mul(GATHER_ARC)
            .mul(bowOf(gatherSince, length.mul(GATHER_ARC_SPAN)))
            .div(float(GATHER_RATE).div(length));

          // Held is the remainder, dark. The hero dot's own particles are dimmed
          // while a carry moves them (carry.ts DOT_CARRY_LIGHT).
          const factor = light
            .mul(isScatter)
            .add(reformLight.mul(isReform))
            .add(gatherLight.mul(isGather))
            .mul(mix(float(1), float(DOT_CARRY_LIGHT), inDot));
          out.assign(
            vec4(
              factor,
              pointLight.mul(isReform),
              landed.mul(isReform),
              reformBow.mul(isReform).add(gatherBow.mul(isGather)),
            ),
          );
        });
        return out;
      })();
    },

    /** The values of one moment of a carry (carry.ts carryMoment). */
    apply(moment: CarryMoment, clockSeconds: number, lengthSeconds: number) {
      kind.value = moment.kind;
      clock.value = clockSeconds;
      length.value = lengthSeconds;
      light.value = moment.light;
      fade.value = moment.fade;
      outline.value = moment.frame;
    },

    /** Ends the carry on the shaders' side: the field is the story's. */
    rest() {
      kind.value = CARRY_KIND.none;
      clock.value = 0;
      first.value = 0;
      seat.value = 0;
      light.value = 1;
      fade.value = 1;
      outline.value = 1;
    },

    /**
     * A re-form's packed targets (carry.ts packTargets) and the light of a
     * particle landed in the title and in the picture (carryLights).
     */
    setTargets(
      packed: { data: Float32Array; titleCount: number; pictureCount: number },
      lights: { title: number; picture: number },
    ) {
      const image = targets.image as { data: Float32Array };
      image.data.set(packed.data.subarray(0, image.data.length));
      targets.needsUpdate = true;
      titleCount.value = packed.titleCount;
      pictureCount.value = packed.pictureCount;
      titleLight.value = lights.title;
      pictureLight.value = lights.picture;
    },
  };
}

export type CarryNodes = ReturnType<typeof createCarryNodes>;
