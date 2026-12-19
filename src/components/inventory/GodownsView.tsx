'use client';

import { useEffect, useRef, type FormEvent } from 'react';
import {
  CircleAlert,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Warehouse,
  X,
} from 'lucide-react';
import { InventoryShell } from './InventoryNav';
import styles from './InventoryPage.module.css';
import { clearApiCache } from '@/lib/api';

export type Godown = { id: string; name: string; address?: string };

type Props = {
  godowns: Godown[];
  loading: boolean;
  saving: boolean;
  error: string;
  name: string;
  address: string;
  editing: string;
  query: string;
  onNameChange: (value: string) => void;
  onAddressChange: (value: string) => void;
  onQueryChange: (value: string) => void;
  onSave: (event: FormEvent) => void;
  onRefresh: () => void;
  onEdit: (godown: Godown) => void;
  onDelete: (id: string) => void;
  onReset: () => void;
};

export default function GodownsView({
  godowns,
  loading,
  saving,
  error,
  name,
  address,
  editing,
  query,
  onNameChange,
  onAddressChange,
  onQueryChange,
  onSave,
  onRefresh,
  onEdit,
  onDelete,
  onReset,
}: Props) {
  const nameInput = useRef<HTMLInputElement>(null);
  const formPanel = useRef<HTMLElement>(null);
  const withAddress = godowns.filter((godown) => godown.address?.trim()).length;
  const visible = godowns.filter((godown) =>
    `${godown.name} ${godown.address || ''}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const refresh = () => {
    clearApiCache();
    onRefresh();
  };

  function focusForm() {
    formPanel.current?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'center',
    });
    nameInput.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (editing) focusForm();
  }, [editing]);

  function addGodown() {
    onReset();
    focusForm();
  }

  return (
    <InventoryShell
      active="godowns"
      action={
        <button
          type="button"
          className="btn-primary inline-flex items-center gap-2 whitespace-nowrap"
          disabled={saving}
          onClick={addGodown}
        >
          <Plus size={16} aria-hidden="true" /> Add Godown
        </button>
      }
    >
      <dl className={styles.figures} aria-label="Godown overview">
        <div>
          <dt>Godowns</dt>
          <dd>{loading ? '—' : godowns.length}</dd>
          <small>Storage locations</small>
        </div>
        <div>
          <dt>With address</dt>
          <dd>{loading ? '—' : withAddress}</dd>
          <small>Easy to locate</small>
        </div>
        <div>
          <dt>Address missing</dt>
          <dd>{loading ? '—' : godowns.length - withAddress}</dd>
          <small>Add to keep details complete</small>
        </div>
      </dl>

      {error && (
        <div role="alert" className={styles.alert}>
          <CircleAlert size={18} aria-hidden="true" />
          <p>{error}</p>
          <button type="button" className={styles.ghostButton} disabled={loading || saving} onClick={refresh}>
            <RefreshCw size={15} aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      <div className={styles.godownLayout}>
        <section className={styles.panel} aria-labelledby="current-godowns-heading" aria-busy={loading}>
          <div className={styles.panelHead}>
            <h2 id="current-godowns-heading">
              Godowns <span className={styles.count}>{loading ? '—' : godowns.length}</span>
            </h2>
            <div className={styles.tools}>
              <label className={styles.search}>
                <Search size={15} aria-hidden="true" />
                <input
                  aria-label="Search godowns"
                  placeholder="Search name or address"
                  value={query}
                  onChange={(event) => onQueryChange(event.target.value)}
                />
                {query && (
                  <button type="button" aria-label="Clear godown search" onClick={() => onQueryChange('')}>
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </label>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Refresh godowns"
                title="Refresh"
                disabled={loading || saving}
                onClick={refresh}
              >
                <RefreshCw size={15} className={loading ? 'animate-spin' : undefined} aria-hidden="true" />
              </button>
            </div>
          </div>

          {loading ? (
            <div className={styles.state} role="status">
              <Loader2 size={22} className="animate-spin" aria-hidden="true" />
              <p>Loading godowns...</p>
            </div>
          ) : godowns.length === 0 ? (
            <div className={styles.state} role="status">
              <Warehouse size={26} aria-hidden="true" />
              <p>{error ? 'Unable to load godowns' : 'No godowns yet'}</p>
              <small>
                {error
                  ? 'Godowns could not be loaded. Use Retry to try again.'
                  : 'Add your first storage location using the form.'}
              </small>
              {!error && (
                <button
                  type="button"
                  className="btn-secondary inline-flex items-center gap-2"
                  disabled={saving}
                  onClick={addGodown}
                >
                  <Plus size={15} aria-hidden="true" /> Add your first godown
                </button>
              )}
            </div>
          ) : visible.length === 0 ? (
            <div className={styles.state} role="status">
              <Search size={24} aria-hidden="true" />
              <p>No godowns match your search</p>
              <button type="button" className="btn-secondary" onClick={() => onQueryChange('')}>
                Clear search
              </button>
            </div>
          ) : (
            <>
              <div className={styles.tableWrap}>
                <table className={`${styles.table} ${styles.godownTable}`}>
                  <thead>
                    <tr>
                      <th scope="col">Godown</th>
                      <th scope="col">Address</th>
                      <th scope="col" className={styles.num}>
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((godown) => (
                      <tr key={godown.id} data-editing={editing === godown.id || undefined}>
                        <td className={styles.itemCell}>
                          <span className={styles.godownName}>
                            <Warehouse size={15} aria-hidden="true" />
                            <strong>{godown.name}</strong>
                            {editing === godown.id && <span className={styles.editingTag}>Editing</span>}
                          </span>
                        </td>
                        <td className={styles.addressCell}>
                          {godown.address?.trim() ? (
                            <span className={styles.address}>
                              <MapPin size={13} aria-hidden="true" />
                              {godown.address.trim()}
                            </span>
                          ) : (
                            <span className={styles.muted}>No address added</span>
                          )}
                        </td>
                        <td className={`${styles.num} ${styles.actionCell}`}>
                          <span className={styles.rowActions}>
                            <button
                              type="button"
                              disabled={saving}
                              aria-label={`Edit ${godown.name}`}
                              onClick={() => {
                                onEdit(godown);
                                if (editing === godown.id) focusForm();
                              }}
                            >
                              <Pencil size={13} aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              data-danger
                              disabled={saving}
                              aria-label={`Delete ${godown.name}`}
                              onClick={() => onDelete(godown.id)}
                            >
                              <Trash2 size={13} aria-hidden="true" />
                              <span>Delete</span>
                            </button>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <footer className={styles.footer}>
                <span>
                  Showing {visible.length} of {godowns.length} godowns
                </span>
              </footer>
            </>
          )}
        </section>

        <section ref={formPanel} className={styles.panel} aria-labelledby="godown-form-heading">
          <div className={styles.panelHead}>
            <h2 id="godown-form-heading">{editing ? 'Edit godown' : 'Add godown'}</h2>
          </div>
          <form onSubmit={onSave} className={styles.form}>
            <fieldset disabled={saving} className={`${styles.fields} ${styles.singleColumn}`}>
              <label htmlFor="godown-name">
                Godown name <span className={styles.required}>*</span>
                <input
                  ref={nameInput}
                  id="godown-name"
                  required
                  maxLength={100}
                  placeholder="e.g. Main warehouse"
                  value={name}
                  onChange={(event) => onNameChange(event.target.value)}
                />
              </label>
              <label htmlFor="godown-address">
                Address <span className={styles.optional}>Optional</span>
                <textarea
                  id="godown-address"
                  maxLength={2000}
                  rows={4}
                  placeholder="Street, area, city and PIN code"
                  value={address}
                  onChange={(event) => onAddressChange(event.target.value)}
                />
              </label>
            </fieldset>
            <div className={styles.formFooter}>
              {editing ? (
                <button
                  type="button"
                  className="btn-secondary inline-flex items-center gap-2"
                  disabled={saving}
                  onClick={onReset}
                >
                  <X size={15} aria-hidden="true" /> Cancel
                </button>
              ) : (
                <span>Linked to the selected company and branch.</span>
              )}
              <button
                type="submit"
                className="btn-primary inline-flex items-center gap-2 whitespace-nowrap"
                disabled={saving || !name.trim()}
              >
                {saving ? (
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Save size={16} aria-hidden="true" />
                )}
                {saving ? 'Saving...' : editing ? 'Save changes' : 'Save godown'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </InventoryShell>
  );
}
