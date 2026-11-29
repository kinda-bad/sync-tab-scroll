<script lang="ts">
  import Modal from './Modal.svelte';
  import Button from './Button.svelte';
  import ListRow from './ListRow.svelte';
  import TextInput from './TextInput.svelte';
  import { catalogueSlugError, fieldValidationError } from '../ui/input-validation';
  import { createCatalogue, createInvite, fetchOwners, uploadSong, type CatalogueOwner } from '../catalog/authoring-api';

  // In-app authoring surface (ui.md In-App Authoring, Phase 2) — a standalone
  // modal opened from AccountMenu's "My catalogues" entry (T011), never a tab
  // inside SettingsModal/SongPartModal (authoring is a distinct activity from
  // picking a song to play). The HTTP calls live in authoring-api.ts.
  let {
    open,
    onClose,
    ownedCatalogueIds = [],
    onCatalogueCreated = () => {},
    songUploadEnabled = true,
  }: {
    open: boolean;
    onClose?: () => void;
    ownedCatalogueIds?: string[];
    onCatalogueCreated?: (catalogueId: string) => void;
    /** T014: absent (not disabled) "Add song" per-row when the server has upload gated off. */
    songUploadEnabled?: boolean;
  } = $props();

  let showCreateForm = $state(false);
  let slug = $state('');
  let name = $state('');
  let visibility = $state<'public' | 'private'>('public');
  let key = $state('');
  let createError = $state<string | null>(null);
  let creating = $state(false);

  // T009: non-authoritative inline feedback — UX only, the actual
  // enforcement is server-side. The slug uses the server's own shared rule
  // (catalogueSlugError, F037); name and key mirror validateField's caps.
  let slugError = $state<string | null>(null);
  let nameError = $state<string | null>(null);
  let keyError = $state<string | null>(null);

  function resetCreateForm(): void {
    showCreateForm = false;
    slug = '';
    name = '';
    visibility = 'public';
    key = '';
    createError = null;
    slugError = null;
    nameError = null;
    keyError = null;
    creating = false;
  }

  async function submitCreate(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    createError = null;
    creating = true;
    const result = await createCatalogue({ slug, name, visibility, key });
    creating = false;
    if (!result.ok) {
      // Inline, not a toast (ui.md's stated rationale for authoring-form
      // errors — the user needs to see it next to the input to retry).
      createError = result.error;
      return;
    }
    onCatalogueCreated(result.catalogueId);
    resetCreateForm();
  }

  // T013: per-catalogue "Add song" panel.
  let openSongPanelFor = $state<string | null>(null);
  let artist = $state('');
  let title = $state('');
  let submitterName = $state('');
  let tosAccepted = $state(false);
  let songFile = $state<FileList | undefined>();
  type SongUploadState = 'idle' | 'uploading' | 'processing' | 'error';
  let songUploadState = $state<SongUploadState>('idle');
  let songUploadError = $state<string | null>(null);

  // T011: non-authoritative inline feedback mirroring server/src/routes/
  // song-upload-route.ts's validateField caps — UX only.
  let artistError = $state<string | null>(null);
  let titleError = $state<string | null>(null);
  let submitterNameError = $state<string | null>(null);

  function toggleSongPanel(catalogueId: string): void {
    openSongPanelFor = openSongPanelFor === catalogueId ? null : catalogueId;
    artist = '';
    title = '';
    submitterName = '';
    tosAccepted = false;
    songFile = undefined;
    songUploadState = 'idle';
    songUploadError = null;
    artistError = null;
    titleError = null;
    submitterNameError = null;
  }

  async function submitSong(event: SubmitEvent, catalogueId: string): Promise<void> {
    event.preventDefault();
    const file = songFile?.[0];
    if (!file || !artist || !title || !submitterName || !tosAccepted) return;

    songUploadState = 'uploading';
    songUploadError = null;
    // Transfer finishing (100% sent) is the real signal the request has left
    // the client and the server's pipeline extraction is what's left — not a
    // fixed timer.
    const result = await uploadSong(
      catalogueId,
      { artist, title, submitterName, file },
      {
        onSent: () => {
          if (songUploadState === 'uploading') songUploadState = 'processing';
        },
      },
    );
    if (result.ok) {
      toggleSongPanel(catalogueId); // reset the form; closes the panel
    } else {
      songUploadState = 'error';
      songUploadError = result.error;
    }
  }

  // T018: per-catalogue "Co-owners" panel.
  let openOwnersPanelFor = $state<string | null>(null);
  let owners = $state<CatalogueOwner[]>([]);
  let ownersError = $state<string | null>(null);
  let inviteLink = $state<string | null>(null);
  let generatingInvite = $state(false);

  async function toggleOwnersPanel(catalogueId: string): Promise<void> {
    if (openOwnersPanelFor === catalogueId) {
      openOwnersPanelFor = null;
      return;
    }
    openOwnersPanelFor = catalogueId;
    owners = [];
    ownersError = null;
    inviteLink = null;
    const result = await fetchOwners(catalogueId);
    if (result.ok) owners = result.owners;
    else ownersError = result.error;
  }

  async function generateInvite(catalogueId: string): Promise<void> {
    generatingInvite = true;
    const result = await createInvite(catalogueId, window.location.origin);
    generatingInvite = false;
    if (result.ok) inviteLink = result.link;
    else ownersError = result.error;
  }
</script>

<Modal {open} title="My catalogues" {onClose}>
  {#if ownedCatalogueIds.length === 0 && !showCreateForm}
    <p class="empty-state">No catalogues yet — create one to get started.</p>
  {/if}

  {#if ownedCatalogueIds.length > 0}
    <ul class="catalogue-list">
      {#each ownedCatalogueIds as catalogueId (catalogueId)}
        <ListRow label={catalogueId}>
          {#if songUploadEnabled}
            <Button variant="ghost" label="Add song" onclick={() => toggleSongPanel(catalogueId)} />
          {/if}
          <Button variant="ghost" label="Co-owners" onclick={() => void toggleOwnersPanel(catalogueId)} />
        </ListRow>

        {#if openSongPanelFor === catalogueId}
          <li class="catalogue-panel">
            <form class="song-form" onsubmit={(e) => void submitSong(e, catalogueId)}>
              <label class="file-field">
                <span class="file-label">Guitar Pro file</span>
                <input type="file" accept=".gp,.gp3,.gp4,.gp5,.gpx" bind:files={songFile} required />
              </label>
              <TextInput label="Artist" placeholder="Artist" bind:value={artist} required error={artistError} onblur={() => (artistError = fieldValidationError(artist, 128, 'Artist'))} />
              <TextInput label="Title" placeholder="Title" bind:value={title} required error={titleError} onblur={() => (titleError = fieldValidationError(title, 128, 'Title'))} />
              <TextInput
                label="Submitter name"
                placeholder="Submitter name"
                bind:value={submitterName}
                required
                error={submitterNameError}
                onblur={() => (submitterNameError = fieldValidationError(submitterName, 128, 'Submitter name'))}
              />
              <label><input type="checkbox" bind:checked={tosAccepted} /> I have the right to distribute this song</label>
              {#if songUploadState === 'uploading'}
                <p class="song-status">Uploading…</p>
              {:else if songUploadState === 'processing'}
                <p class="song-status">Processing…</p>
              {:else if songUploadState === 'error'}
                <p class="form-error">{songUploadError}</p>
              {/if}
              <div class="form-actions">
                <Button
                  type="submit"
                  variant="riot"
                  label="Upload song"
                  disabled={songUploadState === 'uploading' || songUploadState === 'processing'}
                />
                <Button variant="ghost" label="Cancel" onclick={() => toggleSongPanel(catalogueId)} />
              </div>
            </form>
          </li>
        {/if}

        {#if openOwnersPanelFor === catalogueId}
          <li class="catalogue-panel owners-panel">
            {#if ownersError}
              <p class="form-error">{ownersError}</p>
            {:else}
              <ul class="owners-list">
                {#each owners as owner (owner.userId)}
                  <li>{owner.displayName}</li>
                {/each}
              </ul>
            {/if}
            <Button variant="ghost" label="Generate invite link" disabled={generatingInvite} onclick={() => void generateInvite(catalogueId)} />
            {#if inviteLink}
              <input
                type="text"
                readonly
                value={inviteLink}
                class="invite-link"
                aria-label="Invite link"
                onclick={(e) => e.currentTarget.select()}
              />
            {/if}
          </li>
        {/if}
      {/each}
    </ul>
  {/if}

  {#if !showCreateForm}
    <Button variant="riot" label="Create catalogue" onclick={() => (showCreateForm = true)} />
  {:else}
    <form class="create-form" onsubmit={(e) => void submitCreate(e)}>
      <TextInput label="Slug" placeholder="Slug (e.g. my-band)" bind:value={slug} required error={slugError} onblur={() => (slugError = catalogueSlugError(slug))} />
      <TextInput label="Display name" placeholder="Display name" bind:value={name} required error={nameError} onblur={() => (nameError = fieldValidationError(name, 128, 'Name'))} />
      <fieldset class="visibility">
        <legend class="file-label">Visibility</legend>
        <label><input type="radio" name="visibility" value="public" bind:group={visibility} /> Public</label>
        <label><input type="radio" name="visibility" value="private" bind:group={visibility} /> Private</label>
      </fieldset>
      {#if visibility === 'private'}
        <TextInput label="Activation key" placeholder="Activation key" bind:value={key} required error={keyError} onblur={() => (keyError = fieldValidationError(key, 256, 'Activation key'))} />
      {/if}
      {#if createError}
        <p class="form-error">{createError}</p>
      {/if}
      <div class="form-actions">
        <Button type="submit" variant="riot" label="Save catalogue" disabled={creating} />
        <Button variant="ghost" label="Cancel" onclick={resetCreateForm} />
      </div>
    </form>
  {/if}
</Modal>

<style>
  .empty-state {
    color: var(--ink-dim);
    font-size: var(--text-base);
  }

  .catalogue-list {
    list-style: none;
    margin: 0 0 var(--space-4) 0;
    padding: 0;
  }

  .create-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin-top: var(--space-3);
  }

  .visibility {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    border: 0;
    margin: 0;
    padding: 0;
  }

  /* Same look as TextInput's own label. */
  .file-label {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-dim);
  }

  .file-field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .visibility .file-label {
    flex-basis: 100%;
    padding: 0;
  }

  .form-error {
    color: var(--hazard);
    font-size: var(--text-md);
  }

  .form-actions {
    display: flex;
    gap: var(--space-2);
  }

  .catalogue-panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0 0 var(--space-3) 0;
    padding: var(--space-2) var(--space-3);
    border-left: 2px solid var(--border);
  }

  .song-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .song-status {
    color: var(--ink-dim);
    font-size: var(--text-md);
  }

  .owners-list {
    list-style: none;
    margin: 0;
    padding: 0;
    font-family: var(--font-mono);
    font-size: var(--text-base);
    color: var(--ink);
  }

  .invite-link {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--ink);
    padding: var(--space-2);
  }
</style>
