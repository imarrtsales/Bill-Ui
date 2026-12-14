import { sumMoney } from '@/lib/billing';
import type { Party, PartyGroup } from '@/types';

export function buildPartyOverview(parties: Party[], groups: PartyGroup[]) {
  const balance = (party: Party) => Number.isFinite(Number(party.balanceDue)) ? Number(party.balanceDue) : 0;
  const groupCounts = new Map<string, number>();
  const byId = new Map(groups.map((group) => [group.id, group]));
  const byName = new Map(groups.map((group) => [group.name, group]));
  for (const party of parties) {
    const group = party.groupId ? byId.get(party.groupId) : byName.get(party.group ?? '');
    if (group) groupCounts.set(group.id, (groupCounts.get(group.id) ?? 0) + 1);
  }
  const toReceive = parties.filter((party) => balance(party) > 0);
  const toPay = parties.filter((party) => balance(party) < 0);
  return {
    partyCount: parties.length,
    groupCount: groups.length,
    ungroupedCount: parties.filter((party) => !party.groupId && !party.group?.trim()).length,
    receivable: sumMoney(toReceive.map(balance)),
    payable: sumMoney(toPay.map((party) => -balance(party))),
    receivableCount: toReceive.length,
    payableCount: toPay.length,
    outstanding: [...toReceive].sort((a, b) => balance(b) - balance(a)).slice(0, 5),
    payables: [...toPay].sort((a, b) => balance(a) - balance(b)).slice(0, 5),
    groups: groups.map((group) => ({ ...group, count: groupCounts.get(group.id) ?? 0 })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}