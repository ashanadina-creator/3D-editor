import { createAnimeBaseMesh } from './animeBaseMesh';
import type { MeshData } from '../../engine/types';

export interface AnimeGirlV2Options {
  color?: string;
}

export function generateAnimeGirlParts(options: AnimeGirlV2Options = {}): Array<{
  name: string; color: string; mesh: MeshData;
}> {
  const baseMesh=createAnimeBaseMesh({toon:true,color:options.color??'#f7dacb'});
  const geometry=baseMesh.geometry;
  const position=geometry.getAttribute('position');
  const index=geometry.getIndex();
  const vertices=Array.from({length:position.count},(_,id)=>({
    id,
    pos:[position.getX(id),position.getY(id),position.getZ(id)] as [number,number,number],
  }));
  const faces=Array.from({length:Math.floor((index?.count??0)/3)},(_,id)=>({
    id,
    vertIds:[index!.getX(id*3),index!.getX(id*3+1),index!.getX(id*3+2)],
  }));
  geometry.dispose();
  const material=baseMesh.material;
  if(Array.isArray(material)) material.forEach(item=>item.dispose());
  else material.dispose();
  return [{
    name:'body',
    color:options.color??'#f7dacb',
    mesh:{vertices,faces,nextVertId:vertices.length,nextFaceId:faces.length},
  }];
}
