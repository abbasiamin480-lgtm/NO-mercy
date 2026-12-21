import { TeamColor } from './SoldierModel';
import { ThrowableKind } from './ThrowableManager';
import { WeaponType } from './WeaponModel';

export type LoadoutId = 1 | 2 | 3;
export type TopCategory = 'multiplayer' | 'battle_royale';
export type GameMode = 'team_battle' | 'search_destroy' | 'survival' | 'battle_royale';
export type SurvivalType = 'solo' | 'squad';
export type MapId = 'ruined_city' | 'sector_d2';
export type WeatherMode = 'dust_day' | 'night_sandstorm';
export type DifficultyLevel = 'easy' | 'normal' | 'hard';

export interface MatchConfig {
  category: TopCategory;
  mapId: MapId;
  weather: WeatherMode;
  mode: GameMode;
  survivalType: SurvivalType;
  playerTeam: TeamColor;
  loadoutId: LoadoutId;
  difficulty: DifficultyLevel;
}

export interface LoadoutSpec {
  id: LoadoutId;
  name: string;
  primary: WeaponType;
  primaryLabel: string;
  primaryMag: number;
  primaryReserve: number;
  pistolMag: number;
  pistolReserve: number;
  fragCount: number;
  utilityKind: ThrowableKind | null;
  utilityLabel: string;
  utilityCount: number;
}

export const LOADOUTS: Record<LoadoutId, LoadoutSpec> = {
  1: {
    id: 1,
    name: 'ASSAULT',
    primary: 'rifle',
    primaryLabel: 'AK-47 RIFLE',
    primaryMag: 30,
    primaryReserve: 150,
    pistolMag: 12,
    pistolReserve: 60,
    fragCount: 1,
    utilityKind: 'flare',
    utilityLabel: 'GROUND FLARE',
    utilityCount: 1,
  },
  2: {
    id: 2,
    name: 'SNIPER',
    primary: 'sniper',
    primaryLabel: 'M24-X SNIPER',
    primaryMag: 5,
    primaryReserve: 25,
    pistolMag: 12,
    pistolReserve: 60,
    fragCount: 2,
    utilityKind: null,
    utilityLabel: 'NONE',
    utilityCount: 0,
  },
  3: {
    id: 3,
    name: 'CQB',
    primary: 'shotgun',
    primaryLabel: 'M870 SHOTGUN',
    primaryMag: 8,
    primaryReserve: 32,
    pistolMag: 12,
    pistolReserve: 60,
    fragCount: 1,
    utilityKind: 'smoke',
    utilityLabel: 'SMOKE GRENADE',
    utilityCount: 1,
  },
};
