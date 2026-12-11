// What the pets are like between rounds, for one window.
//
// Mo's advancePets (planner/rounds.ts) moves each pet that reached a home to that home and
// counts its rounds away. This file adds two things on top, without changing it:
//
// 1. afterRound: a pet that wandered keeps going from where its walk ended, and the wander
//    counts as a round away from its own home. Without that, a pet with only two homes to
//    choose from could never go anywhere again: it may not stay at the home it's at, and may
//    not go back to its own home until it has been away for OWN_HOME_WAIT rounds, which a
//    round of wandering never added to. It wandered forever.
//
// 2. stopPartway: a box change stops a round early (server.ts, replanNow). Each pet then goes
//    on from the square it is on. A pet that hadn't finished its route keeps the choices it
//    had at the start of the round, so it can still head for a home rather than wander.

import { advancePets, type RoundPet, type RoundResult } from './planner/rounds.js';
import type { Plan } from './planner/types.js';

// The pets for the next round, after a round that ran to the end.
export function afterRound(pets: RoundPet[], result: RoundResult): RoundPet[] {
  const next = advancePets(pets, result.destinations);
  return next.map(function (pet) {
    if (!result.wanderers.includes(pet.id)) return pet;
    const walk = result.plan ? result.plan.get(pet.id) : undefined;
    return {
      ...pet,
      roundsAway: pet.roundsAway + 1,
      at: walk && walk.length > 0 ? walk[walk.length - 1] : pet.at,
    };
  });
}

// The pets for the next round, when the round was stopped at `tick`.
//   before: the pets as the stopped round started
//   after:  the pets as afterRound left them (as if the round had finished)
//   plan:   the stopped round's routes
// A pet whose route had ended by `tick` finished the round, so it is as `after` says. Any
// other pet didn't, so it is as it was in `before`. Either way it starts where it is now.
export function stopPartway(before: RoundPet[], after: RoundPet[], plan: Plan, tick: number): RoundPet[] {
  return after.map(function (pet) {
    const route = plan.get(pet.id);
    if (!route || route.length === 0) return { ...pet };
    const t = Math.max(0, tick);
    const finished = t >= route.length - 1;
    const earlier = before.find(function (p) { return p.id === pet.id; });
    const base = finished || !earlier ? pet : earlier;
    return { ...base, at: route[Math.min(t, route.length - 1)] };
  });
}
