import type { SceneObject, Vec3 } from '../engine/types';

export type ZeliyaPrimitive = 'cube' | 'sphere' | 'cylinder' | 'torus' | 'plane';
export type ZeliyaFace = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

export interface ZeliyaObject {
  readonly id: string;
  readonly name: string;
  move(x: number, y: number, z: number): this;
  rotate(x: number, y: number, z: number): this;
  scale(value: number | Vec3): this;
  color(value: string): this;
  roughness(value: number): this;
  metallic(value: number): this;
  smoothShading(enabled?: boolean): this;
  face(direction: ZeliyaFace): ZeliyaFaceSelection;
  inspect(): Readonly<SceneObject>;
}

export interface ZeliyaFaceSelection {
  extrude(distance: number, inset?: number): ZeliyaObject;
}

export interface ZeliyaModelingApi {
  model<T>(name: string, build: (zeliya: ZeliyaModelingApi) => T): T;
  cube(name: string, size?: number | Vec3): ZeliyaObject;
  sphere(name: string, radius?: number): ZeliyaObject;
  cylinder(name: string, radius?: number, height?: number): ZeliyaObject;
  torus(name: string, radius?: number, tube?: number): ZeliyaObject;
  plane(name: string, size?: number): ZeliyaObject;
  add(...objects: ZeliyaObject[]): void;
}
