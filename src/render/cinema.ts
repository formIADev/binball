import { Camera } from '@babylonjs/core/Cameras/camera';
import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Vector2, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PostProcess } from '@babylonjs/core/PostProcesses/postProcess';
import { BALL } from '../sim/config';
import type { Vec3 } from '../sim/types';
import type { Stage } from './scene';

export interface Cinema {
  /**
   * `subject` : le point le plus lointain à garder net, ou null hors des plans de cinéma.
   * `velocity` : celle du ballon à l'écran, ralenti compris.
   */
  update(subject: Vec3 | null, ball: Vec3, velocity: Vec3, seconds: number): void;
}

/** Le flou commence cette distance derrière le sujet, et grandit sur `DEPTH_RANGE` mètres. */
const DEPTH_MARGIN = 0.9;
const DEPTH_RANGE = 3.5;
/** Rayon du flou le plus fort, en part de la hauteur de l'image. */
const BLUR_RADIUS = 0.0075;
/** Le flou s'installe et se retire à cette vitesse. */
const FADE_RATE = 7;
/** Temps de pose de la caméra. */
const SHUTTER_SECONDS = 0.014;

ShaderStore.ShadersStore['cinemaFragmentShader'] = `
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform sampler2D depthSampler;
uniform float aspect;
uniform float near;
uniform float range;
uniform float radius;
uniform vec2 ballFrom;
uniform vec2 ballTo;
uniform float ballRadius;

const int TAPS = 22;
const int STREAK = 12;

float blurAt(vec2 uv) {
  float depth = texture2D(depthSampler, uv).r;
  // Rien de dessiné : le fond, très loin.
  return depth <= 0. ? 1. : clamp((depth - near) / range, 0., 1.);
}

void main(void) {
  vec4 color = texture2D(textureSampler, vUV);
  float blur = blurAt(vUV);
  if (radius * blur > .0005) {
    float total = 1.;
    for (int i = 0; i < TAPS; i++) {
      float turn = 2.39996 * float(i);
      vec2 offset = sqrt((float(i) + .5) / float(TAPS)) * radius * blur * vec2(cos(turn) / aspect, sin(turn));
      // Ce qui est net ne bave pas sur ce qui est flou.
      float weight = clamp(blurAt(vUV + offset) / blur, 0., 1.);
      color += texture2D(textureSampler, vUV + offset) * weight;
      total += weight;
    }
    color /= total;
  }
  vec2 path = ballTo - ballFrom;
  if (ballRadius > 0.) {
    // Le ballon laisse sa trace sur tout ce qu'il a traversé pendant la pose.
    vec2 stretch = vec2(aspect, 1.);
    vec2 along = path * stretch;
    vec2 from = (vUV - ballFrom) * stretch;
    float closest = clamp(dot(from, along) / dot(along, along), 0., 1.);
    float inside = 1. - smoothstep(.95, 1.15, length(from - closest * along) / ballRadius);
    if (inside > 0.) {
      vec4 streak = vec4(0.);
      for (int i = 0; i < STREAK; i++) streak += texture2D(textureSampler, vUV + path * ((float(i) + .5) / float(STREAK) - .5));
      color = mix(color, streak / float(STREAK), inside);
    }
  }
  gl_FragColor = color;
}`;

/**
 * Arrière-plan flou et traînée du ballon, pour les super-tirs, les tirs et les paniers. En dehors, la passe
 * est retirée et ne coûte rien. `depth` : la profondeur déjà dessinée pour l'ombre des creux.
 */
export function createCinema({ engine, scene }: Stage, depth: BaseTexture): Cinema {
  const camera = scene.activeCamera!;
  const pass = new PostProcess('cinema', 'cinema', ['aspect', 'near', 'range', 'radius', 'ballFrom', 'ballTo', 'ballRadius'], ['depthSampler'], 1, null, Constants.TEXTURE_BILINEAR_SAMPLINGMODE, engine);
  let strength = 0;
  let attached = false;
  let focus: Vec3 = { x: 0, y: 0, z: 0 };
  const from = new Vector3();
  const to = new Vector3();
  const screen = (point: Vector3) => {
    const { x, y } = Vector3.TransformCoordinates(point, scene.getTransformMatrix());
    return new Vector2((x + 1) / 2, (y + 1) / 2);
  };

  pass.onApply = (effect) => {
    const aspect = engine.getRenderWidth() / engine.getRenderHeight();
    const view = scene.getViewMatrix();
    effect.setTexture('depthSampler', depth);
    effect.setFloat('aspect', aspect);
    // Le ballon aussi reste net, où qu'il aille.
    const farthest = Math.max(Vector3.TransformCoordinates(new Vector3(focus.x, focus.y, focus.z), view).z, Vector3.TransformCoordinates(to, view).z);
    effect.setFloat('near', farthest + DEPTH_MARGIN);
    effect.setFloat('range', DEPTH_RANGE);
    effect.setFloat('radius', BLUR_RADIUS * strength);
    const [start, end] = [screen(from), screen(to)];
    const away = Vector3.TransformCoordinates(to, view).z;
    const height = 2 * away * Math.tan(verticalFov(camera, aspect) / 2);
    const size = BALL.radius / height;
    // À l'arrêt ou derrière la caméra, il n'y a pas de trace.
    const moving = away > camera.minZ && Math.hypot((end.x - start.x) * aspect, end.y - start.y) > 0.15 * size;
    effect.setVector2('ballFrom', start);
    effect.setVector2('ballTo', end);
    effect.setFloat('ballRadius', moving ? size : 0);
  };

  return {
    update(subject, ball, velocity, seconds) {
      if (subject) focus = { ...subject };
      strength += ((subject ? 1 : 0) - strength) * (1 - Math.exp(-FADE_RATE * seconds));
      const half = SHUTTER_SECONDS / 2;
      from.set(ball.x - velocity.x * half, ball.y - velocity.y * half, ball.z - velocity.z * half);
      to.set(ball.x + velocity.x * half, ball.y + velocity.y * half, ball.z + velocity.z * half);
      const wanted = subject !== null || strength > 0.02;
      if (wanted === attached || (wanted && !pass.isReady())) return;
      attached = wanted;
      if (wanted) camera.attachPostProcess(pass);
      else camera.detachPostProcess(pass);
    },
  };
}

const verticalFov = ({ fov, fovMode }: Camera, aspect: number): number =>
  fovMode === Camera.FOVMODE_VERTICAL_FIXED ? fov : 2 * Math.atan(Math.tan(fov / 2) / aspect);
