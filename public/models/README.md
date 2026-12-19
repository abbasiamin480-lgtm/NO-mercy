# Custom Rigged Soldier Model

To swap the procedural anatomical soldier silhouette for a rigged `.glb` model:
1. Place your rigged character file at `public/models/soldier.glb` (1.8m scale, Y-up, facing +Z).
2. Set `"model": "soldier.glb"` in `public/models/manifest.json`.

The loader in `src/game/SoldierModel.ts` uses `GLTFLoader` + `SkeletonUtils.clone` + `THREE.AnimationMixer` and automatically attaches team armbands, head/body hitzones, and IR weapon lasers.
