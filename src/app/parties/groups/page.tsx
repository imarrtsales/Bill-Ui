'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeftRight, FolderPlus, Pencil, Search, Trash2, UserPlus, Users } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import Modal from '@/components/Modal';
import ConfirmDialog from '@/components/ConfirmDialog';
import { GroupCodeField } from '@/components/parties/AddPartyGroupModal';
import { useNextGroupCode } from '@/components/parties/useNextGroupCode';
import { codeSet, isCodeTaken } from '@/lib/codes';
import { EmptyState, ErrorState, LoadingState } from '@/components/ContentState';
import { api, getAllPages, getApiError, getCached, getCurrentUser } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import { toast } from '@/components/ToastProvider';
import type { Party, PartyGroup } from '@/types';
import { usePageState } from '@/lib/navigation';
import styles from './PartyGroups.module.css';

const TONES = ['brand', 'receive', 'pay', 'violet', 'teal'] as const;
const MAX_AVATARS = 4;

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words.length > 1 ? (words[words.length - 1][0] ?? '') : (words[0]?.[1] ?? '')))
    .toUpperCase()
    .slice(0, 2);
}

/** A stable colour per group, so a group keeps its colour between visits. */
function toneFor(id: string) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return TONES[hash % TONES.length];
}

const matches = (query: string, ...values: (string | null | undefined)[]) => {
  const needle = query.trim().toLowerCase();
  return !needle || values.some((value) => value?.toLowerCase().includes(needle));
};

export default function PartyGroupsPage() {
  const [groups, setGroups] = useState<PartyGroup[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = usePageState('groups.query', '');
  const [form, setForm] = useState<{ id?: string; name: string; code: string } | null>(null);
  const setFormCode = useCallback(
    (code: string) => setForm((current) => (current ? { ...current, code } : current)),
    [],
  );
  const { generating: generatingCode, generate: generateCode } = useNextGroupCode(setFormCode);
  const [removing, setRemoving] = useState<PartyGroup | null>(null);
  const [members, setMembers] = useState<PartyGroup | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [memberQuery, setMemberQuery] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [canDelete, setCanDelete] = useState(false);
  const formCodeTaken = form ? isCodeTaken(form.code, codeSet(groups, form.id)) : false;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [groupResponse, partyResponse] = await Promise.all([
        getCached<PartyGroup[]>('/party-groups'),
        getAllPages<Party>('/parties'),
      ]);
      setGroups(groupResponse.data);
      setParties(partyResponse.data);
    } catch (reason) {
      setError(getApiError(reason, 'Could not load party groups.'));
    } finally {
      setLoading(false);
    }
  }, []);
  // /parties/groups?edit=<id> (from the Reports page) opens that group's edit form once the groups are loaded.
  const editFromLink = useRef(false);
  useEffect(() => {
    if (editFromLink.current || !groups.length) return;
    const id = new URLSearchParams(window.location.search).get('edit');
    const target = id ? groups.find((group) => group.id === id) : undefined;
    editFromLink.current = true;
    if (id) window.history.replaceState(null, '', window.location.pathname);
    if (target) {
      setForm({ id: target.id, name: target.name, code: target.code ?? '' });
      setFormError('');
    }
  }, [groups]);
  useEffect(() => {
    void load();
    void getCurrentUser().then((user) => setCanDelete(user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN'));
  }, [load]);

  const partiesByGroup = useMemo(() => {
    const map = new Map<string, Party[]>();
    for (const party of parties) {
      if (!party.groupId) continue;
      map.set(party.groupId, [...(map.get(party.groupId) ?? []), party]);
    }
    return map;
  }, [parties]);
  const groupNames = useMemo(() => new Map(groups.map((group) => [group.id, group.name])), [groups]);
  const visibleGroups = groups.filter((group) => matches(query, group.name, group.code));

  function openAdd() {
    setForm({ name: '', code: '' });
    setFormError('');
    void generateCode();
  }
  function openEdit(group: PartyGroup) {
    setForm({ id: group.id, name: group.name, code: group.code ?? '' });
    setFormError('');
  }
  function openMembers(group: PartyGroup) {
    setMembers(group);
    setSelected(parties.filter((party) => party.groupId === group.id).map((party) => party.id));
    setMemberQuery('');
    setOnlySelected(false);
    setFormError('');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form || busy || formCodeTaken) return;
    setBusy(true);
    setFormError('');
    try {
      const body = { name: form.name.trim(), code: form.code.trim() || undefined };
      if (form.id) await api.patch('/party-groups/' + form.id, body);
      else await api.post('/party-groups', body);
      setForm(null);
      toast.success('Party group saved');
      await load();
    } catch (reason) {
      setFormError(getApiError(reason, 'Could not save party group.'));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!removing || busy) return;
    setBusy(true);
    setFormError('');
    try {
      await api.delete('/party-groups/' + removing.id);
      setRemoving(null);
      toast.success('Party group deleted');
      await load();
    } catch (reason) {
      setFormError(getApiError(reason, 'Could not delete party group.'));
    } finally {
      setBusy(false);
    }
  }
  async function saveMembers() {
    if (!members || busy) return;
    setBusy(true);
    setFormError('');
    try {
      await api.patch('/party-groups/' + members.id + '/parties', { partyIds: selected });
      setMembers(null);
      toast.success('Group parties updated');
      await load();
    } catch (reason) {
      setFormError(getApiError(reason, 'Could not update group parties.'));
    } finally {
      setBusy(false);
    }
  }

  const memberRows = members
    ? parties.filter(
        (party) =>
          (!onlySelected || selected.includes(party.id)) &&
          matches(memberQuery, party.name, party.code, party.phone, party.group),
      )
    : [];

  return (
    <div className={styles.page}>
      <PageHeader
        title="Party Groups"
        action={
          <button
            type="button"
            className="btn-primary inline-flex items-center gap-2 whitespace-nowrap"
            onClick={openAdd}
          >
            <FolderPlus size={16} /> Add Party Group
          </button>
        }
      />

      <section className={styles.panel} aria-label="Party groups">
        <div className={styles.toolbar}>
          <h2 className={styles.title}>
            Groups <span className={styles.count}>{groups.length}</span>
          </h2>
          <label className={styles.search}>
            <Search size={16} aria-hidden="true" />
            <input
              aria-label="Search party groups"
              placeholder="Search groups"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>

        {loading ? (
          <LoadingState label="Loading party groups..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : !groups.length ? (
          <EmptyState
            icon={Users}
            title="No party groups yet"
            description="Add a group such as Retail, Wholesale, or Distributors."
          />
        ) : !visibleGroups.length ? (
          <EmptyState icon={Search} title="No groups match" description={`Nothing found for "${query.trim()}".`} />
        ) : (
          <ul className={styles.grid}>
            {visibleGroups.map((group) => {
              const list = partiesByGroup.get(group.id) ?? [];
              const count = group.partyCount ?? list.length;
              const receive = list.reduce((total, party) => total + Math.max(0, Number(party.balanceDue ?? 0)), 0);
              const pay = list.reduce((total, party) => total + Math.max(0, -Number(party.balanceDue ?? 0)), 0);
              return (
                <li key={group.id} className={styles.card} data-tone={toneFor(group.id)}>
                  <div className={styles.cardTop}>
                    <span className={styles.groupMark} aria-hidden="true">
                      {initials(group.name)}
                    </span>
                    <div className={styles.groupName}>
                      <Link href={'/parties/details?group=' + group.id} title={'View parties in ' + group.name}>
                        {group.name}
                      </Link>
                      {group.code && <span className={styles.code}>{group.code}</span>}
                    </div>
                    <div className={styles.iconActions}>
                      <button
                        type="button"
                        className={styles.iconButton}
                        aria-label={'Edit ' + group.name}
                        title="Edit group"
                        onClick={() => openEdit(group)}
                      >
                        <Pencil size={15} />
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          className={styles.iconButton}
                          data-danger
                          aria-label={'Delete ' + group.name}
                          title="Delete group"
                          onClick={() => {
                            setRemoving(group);
                            setFormError('');
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>

                  <dl className={styles.stats}>
                    <div>
                      <dt>Parties</dt>
                      <dd>{count}</dd>
                    </div>
                    <div>
                      <dt>{pay > receive ? 'To pay' : 'To receive'}</dt>
                      <dd data-tone={pay > receive ? 'pay' : receive > 0 ? 'receive' : undefined}>
                        {formatCurrency(pay > receive ? pay : receive)}
                      </dd>
                    </div>
                  </dl>

                  <div className={styles.members}>
                    {list.length ? (
                      <>
                        <span className={styles.avatars}>
                          {list.slice(0, MAX_AVATARS).map((party) => (
                            <span key={party.id} className={styles.avatar} title={party.name}>
                              {initials(party.name)}
                            </span>
                          ))}
                          {list.length > MAX_AVATARS && (
                            <span className={styles.avatar} data-more>
                              +{list.length - MAX_AVATARS}
                            </span>
                          )}
                        </span>
                        <span className={styles.memberNames}>
                          {list
                            .slice(0, 2)
                            .map((party) => party.name)
                            .join(', ')}
                          {list.length > 2 ? ` +${list.length - 2}` : ''}
                        </span>
                      </>
                    ) : (
                      <span className={styles.memberNames}>No parties yet</span>
                    )}
                  </div>

                  <button type="button" className={styles.manage} onClick={() => openMembers(group)}>
                    <UserPlus size={16} /> Manage parties
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {form && (
        <Modal
          title={form.id ? 'Edit party group' : 'Add party group'}
          size="sm"
          onClose={() => {
            if (!busy) setForm(null);
          }}
        >
          <form onSubmit={save} className="space-y-4">
            {formError && (
              <p role="alert" className="text-sm text-red-600">
                {formError}
              </p>
            )}
            <GroupCodeField
              value={form.code}
              generating={generatingCode}
              disabled={busy}
              taken={formCodeTaken}
              onChange={(code) => setForm({ ...form, code })}
              onGenerate={form.id ? undefined : () => void generateCode()}
            />
            <label className="block">
              <span className="label">Group name</span>
              <input
                className="input-field"
                autoFocus
                required
                maxLength={60}
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </label>
            <div className={styles.modalFooter}>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => setForm(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy || formCodeTaken || !form.name.trim()}>
                {busy ? 'Saving...' : 'Save group'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {members && (
        <Modal
          title={'Parties in ' + members.name}
          onClose={() => {
            if (!busy) setMembers(null);
          }}
        >
          <div className={styles.memberDialog}>
            <p className={styles.hint}>
              <ArrowLeftRight size={14} aria-hidden="true" /> A party can be in one group. Ticking a party from another
              group moves it here.
            </p>
            {formError && (
              <p role="alert" className="text-sm text-red-600">
                {formError}
              </p>
            )}
            <div className={styles.memberTools}>
              <label className={styles.search}>
                <Search size={16} aria-hidden="true" />
                <input
                  aria-label="Search parties to group"
                  placeholder="Search parties"
                  value={memberQuery}
                  onChange={(event) => setMemberQuery(event.target.value)}
                />
              </label>
              <div className={styles.segment} role="group" aria-label="Show">
                <button type="button" aria-pressed={!onlySelected} onClick={() => setOnlySelected(false)}>
                  All
                </button>
                <button type="button" aria-pressed={onlySelected} onClick={() => setOnlySelected(true)}>
                  Selected <span>{selected.length}</span>
                </button>
              </div>
            </div>

            <ul className={styles.memberList}>
              {memberRows.map((party) => {
                const checked = selected.includes(party.id);
                const from = party.groupId && party.groupId !== members.id ? groupNames.get(party.groupId) : undefined;
                return (
                  <li key={party.id}>
                    <label className={styles.memberRow} data-checked={checked || undefined}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={busy}
                        onChange={(event) =>
                          setSelected((current) =>
                            event.target.checked ? [...current, party.id] : current.filter((id) => id !== party.id),
                          )
                        }
                      />
                      <span className={styles.avatar}>{initials(party.name)}</span>
                      <span className={styles.memberInfo}>
                        <strong>{party.name}</strong>
                        <small>{[party.code, party.phone].filter(Boolean).join(' · ') || 'No contact'}</small>
                      </span>
                      {checked && from ? (
                        <span className={styles.tag} data-tone="pay">
                          Moves from {from}
                        </span>
                      ) : (
                        <span className={styles.tag}>{party.group || 'No group'}</span>
                      )}
                    </label>
                  </li>
                );
              })}
              {!memberRows.length && (
                <li className={styles.memberEmpty}>{onlySelected ? 'No parties selected.' : 'No parties found.'}</li>
              )}
            </ul>

            <div className={styles.modalFooter}>
              <span className={styles.selectedCount}>
                {selected.length} {selected.length === 1 ? 'party' : 'parties'} selected
              </span>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => setMembers(null)}>
                Cancel
              </button>
              <button type="button" className="btn-primary" disabled={busy} onClick={() => void saveMembers()}>
                {busy ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {removing && (
        <ConfirmDialog
          title="Delete party group?"
          message={formError || 'Delete ' + removing.name + '? Groups with parties must be emptied first.'}
          confirmLabel="Delete group"
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => {
            if (!busy) setRemoving(null);
          }}
        />
      )}
    </div>
  );
}
