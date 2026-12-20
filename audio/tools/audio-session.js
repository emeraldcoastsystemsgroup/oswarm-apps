'use strict';
window.AudioSession = class AudioSession {
    constructor(context) { Object.assign(this, context); }
    async fetchProjectsList() {
      try {
        const res = await fetch('/api/audio/editor/projects');
        if (!res.ok) return;
        const data = await res.json();
        this.state.projects = Array.isArray(data.projects) ? data.projects : [];
        this.renderProjectsSelectorAndTable();
        if (!this.state.currentProject && this.state.projects.length > 0) {
          await this.loadProjectById(this.state.projects[0].id);
        }
      } catch {}
    }

    buildProjectRow(p) {
      const tr = document.createElement('tr');
      if (this.state.currentProject?.id === p.id) tr.className = 'active';
      const bpm = p.master?.tempo || p.tempo || 120;
      const tdTitle = document.createElement('td');
      tdTitle.textContent = String(p.title || '');
      const tdBpm = document.createElement('td');
      tdBpm.className = 'num';
      tdBpm.textContent = String(bpm);
      const tdRev = document.createElement('td');
      tdRev.className = 'num';
      tdRev.textContent = String(p.revision || 1);
      tr.append(tdTitle, tdBpm, tdRev);
      tr.addEventListener('click', () => this.loadProjectById(p.id));
      return tr;
    }

    renderProjectsSelectorAndTable() {
      const sel = this.el('select-project-list');
      const tbody = this.el('projects-tbody');
      const rawFilter = String(this.el('input-project-filter')?.value || '').trim();
      const filterText = rawFilter.toLowerCase();
      const catalogLink = this.el('link-export-sessions-json');
      if (catalogLink) {
        catalogLink.href = rawFilter
          ? `/api/audio/editor/catalog/export.json?q=${encodeURIComponent(rawFilter)}`
          : '/api/audio/editor/catalog/export.json';
      }
      if (sel) {
        const blank = document.createElement('option');
        blank.value = '';
        blank.textContent = 'Unsaved Session';
        const opts = [blank, ...this.state.projects.map((p) => {
          const opt = document.createElement('option');
          opt.value = p.id;
          opt.textContent = `${p.title} (Rev ${p.revision || 1})`;
          if (this.state.currentProject?.id === p.id) opt.selected = true;
          return opt;
        })];
        sel.replaceChildren(...opts);
      }
      if (tbody) {
        const filtered = filterText
          ? this.state.projects.filter((p) => String(p.title || '').toLowerCase().includes(filterText))
          : this.state.projects;
        const sumEl = this.el('session-catalog-summary');
        if (sumEl) {
          const total = this.state.projects.length;
          sumEl.textContent = !total
            ? 'No saved sessions'
            : filterText ? `${filtered.length} of ${total} sessions` : `${total} ${total === 1 ? 'session' : 'sessions'}`;
        }
        tbody.replaceChildren(...filtered.map((p) => this.buildProjectRow(p)));
      }
    }

    syncExportLinks(projectId) {
      const box = this.el('mixdown-history-box');
      if (!box) return;
      if (!projectId) { box.hidden = true; return; }
      const enc = encodeURIComponent(projectId);
      const sheet = this.el('link-export-mix-sheet');
      const csv = this.el('link-export-mixdowns-csv');
      const rep = this.el('link-export-session-json');
      if (sheet) sheet.href = `/api/audio/editor/projects/${enc}/mix-sheet.csv`;
      if (csv) csv.href = `/api/audio/editor/projects/${enc}/mixdowns.csv`;
      if (rep) rep.href = `/api/audio/editor/projects/${enc}/report.json`;
      box.hidden = false;
    }

    buildMixdownRow(m) {
      const row = document.createElement('div');
      row.className = 'mixdown-row';
      row.setAttribute('role', 'listitem');
      const meta = document.createElement('div');
      meta.className = 'mixdown-meta';
      const title = document.createElement('span');
      title.className = 'mixdown-title';
      const fmt = String(m.format || 'wav').toUpperCase();
      const dur = Number.isFinite(Number(m.durationSeconds)) ? `${Number(m.durationSeconds).toFixed(1)}s` : '';
      title.textContent = [fmt, dur].filter(Boolean).join(' · ');
      const stats = document.createElement('span');
      const lufs = Number.isFinite(Number(m.lufsIntegrated)) ? `${Number(m.lufsIntegrated).toFixed(1)} LUFS` : 'LUFS n/a';
      const peak = Number.isFinite(Number(m.truePeakDb)) ? `${Number(m.truePeakDb).toFixed(1)} dBTP` : '';
      stats.textContent = [lufs, peak].filter(Boolean).join(' · ');
      meta.append(title, stats);
      const dl = document.createElement('a');
      dl.className = 'btn ghost';
      dl.textContent = 'Download';
      dl.href = `/api/audio/blobs/${encodeURIComponent(String(m.blobHash || ''))}?download=1`;
      row.append(meta, dl);
      return row;
    }

    renderMixdownHistory(mixdowns) {
      const list = this.el('mixdown-history-list');
      const badge = this.el('mixdown-count-badge');
      const fmtSel = this.el('select-mixdown-format-filter');
      if (fmtSel && !fmtSel.dataset.wired) {
        fmtSel.dataset.wired = '1';
        fmtSel.addEventListener('change', () => this.renderMixdownHistory(this.state.mixdowns || []));
      }
      const allItems = Array.isArray(mixdowns) ? mixdowns : [];
      this.state.mixdowns = allItems;
      const fmtFilter = String(fmtSel?.value || '').trim().toLowerCase();
      const items = fmtFilter
        ? allItems.filter((m) => String(m.format || 'wav').toLowerCase() === fmtFilter)
        : allItems;
      if (badge) {
        badge.textContent = fmtFilter
          ? `${items.length} of ${allItems.length} ${allItems.length === 1 ? 'render' : 'renders'}`
          : `${allItems.length} ${allItems.length === 1 ? 'render' : 'renders'}`;
      }
      if (!list) return;
      if (!items.length) {
        const empty = document.createElement('p');
        empty.className = 'mixdown-empty';
        empty.textContent = allItems.length
          ? `No ${fmtFilter.toUpperCase()} renders match this filter.`
          : 'No rendered masters yet. Press Render & Download to create a mastered WAV or MP3.';
        list.replaceChildren(empty);
        return;
      }
      list.replaceChildren(...items.map((m) => this.buildMixdownRow(m)));
    }

    async refreshMixdownHistory(projectId) {
      this.syncExportLinks(projectId);
      if (!projectId) return;
      try {
        const res = await fetch(`/api/audio/editor/projects/${encodeURIComponent(projectId)}/mixdowns`);
        if (!res.ok) return;
        const data = await res.json();
        this.renderMixdownHistory(data.mixdowns || []);
      } catch {}
    }

    async loadProjectById(projectId) {
      if (!projectId) return;
      const res = await fetch(`/api/audio/editor/projects/${encodeURIComponent(projectId)}`);
      if (!res.ok) return;
      const { project } = await res.json();
      if (!project) return;
      await this.applyServerProjectState(project);
      this.setStatus(`Loaded "${project.title}" (Rev ${project.revision || 1}).`);
    }

    async applyServerProjectState(project) {
      this.state.currentProject = project;
      this.state.isDirty = false;
      this.state.sampleRate = Number(project.sampleRate || 48000);
      this.state.tempo = Number(project.tempo || project.master?.tempo || 120);
      this.state.masterGainDb = Number(project.master?.masterGainDb ?? 0);
      if (this.el('project-title')) this.el('project-title').textContent = project.title;
      if (this.el('input-project-title')) this.el('input-project-title').value = project.title;
      if (this.el('input-tempo')) this.el('input-tempo').value = String(this.state.tempo);
      if (this.el('slider-master-gain')) this.el('slider-master-gain').value = String(this.state.masterGainDb);
      if (this.el('val-master-gain')) this.el('val-master-gain').textContent = `${this.state.masterGainDb.toFixed(1)} dB`;
      if (this.el('revision-badge')) this.el('revision-badge').textContent = `Rev ${project.revision || 1}`;

      const loaded = [];
      for (const s of project.stems || []) {
        const audio = await window.AudioUIHelpers.fetchStemPcm(s, this.state.sampleRate);
        const trk = this.createTrackObject(s.name || s.trackName, s.trackName || 'vocals', audio.left, this.state.sampleRate, audio.right);
        Object.assign(trk, {
          id: s.id, persisted: true, blobHash: s.blobHash,
          gainDb: Number(s.gainDb ?? 0), pan: Number(s.pan ?? 0),
          eqLowDb: Number(s.eqLowDb ?? 0), eqMidDb: Number(s.eqMidDb ?? 0), eqHighDb: Number(s.eqHighDb ?? 0),
          compRatio: Number(s.compRatio ?? 2.5), reverbMix: Number(s.reverbMix ?? 0.08),
          distortionMode: s.distortionMode || 'bypass', driveDb: Number(s.driveDb ?? 0),
          hpf: Boolean(s.hpf), ducking: Boolean(s.ducking), muted: Boolean(s.muted), solo: Boolean(s.solo),
        });
        this.recomputeTrackDsp(trk);
        loaded.push(trk);
      }
      this.state.tracks = loaded;
      this.state.removedStemIds.clear();
      this.state.selectedTrackIdx = Math.min(this.state.selectedTrackIdx, Math.max(0, loaded.length - 1));
      this.renderTracksDom();
      this.syncChannelStripFromSelectedTrack();
      this.renderProjectsSelectorAndTable();
      this.emitSurfaceContext();
      void this.refreshMixdownHistory(project.id);
    }

    async createNewProject({ preserveDraft = false } = {}) {
      const title = this.el('input-project-title')?.value?.trim() || 'Studio Arrangement';
      const tempo = Number(this.el('input-tempo')?.value) || 120;
      const sampleRate = Number(this.el('select-sample-rate')?.value) || 48000;
      const res = await fetch('/api/audio/editor/agent-projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, tempo, sampleRate }),
      });
      if (!res.ok) { this.setStatus('Unable to create project.', true); return null; }
      const { project } = await res.json();
      if (preserveDraft) this.state.currentProject = project;
      else await this.applyServerProjectState(project);
      await this.fetchProjectsList();
      this.setStatus(`Created session "${project.title}" (Rev ${project.revision}).`);
      return project;
    }

    async persistUnsavedStems(projectId) {
      const pending = this.state.tracks.filter(track => !track.persisted || !track.blobHash);
      for (const track of pending) {
        try {
          const wav = window.AudioUIHelpers.encodeTrackToWav(track, this.state.sampleRate);
          if (wav.byteLength > 8 * 1024 * 1024) {
            this.setStatus(`Could not save "${track.name}". Shorten the WAV stem to 8 MiB or less and try again.`, true);
            return false;
          }
          const form = new FormData();
          form.set('name', track.name);
          form.set('trackName', track.role);
          form.set('audio', new Blob([wav], { type: 'audio/wav' }), 'stem.wav');
          const res = await fetch(`/api/audio/editor/projects/${encodeURIComponent(projectId)}/stems`, {
            method: 'POST', body: form,
          });
          if (!res.ok) throw new Error('Stem upload refused');
          const out = await res.json();
          track.id = out.stem.id;
          track.blobHash = out.blobHash;
          track.persisted = true;
        } catch {
          this.setStatus(`Could not save "${track.name}". Your tracks are still in the editor. Try Save Revision again.`, true);
          return false;
        }
      }
      return true;
    }

    pendingTrackRemovals(project) {
      const existing = new Set((project.stems || []).map(stem => stem.id));
      return [...this.state.removedStemIds].filter(id => existing.has(id))
        .map(trackId => ({ type: 'removeTrack', trackId }));
    }

    saveCurrentProjectRevision() {
      this.saving ||= this.commitRevision().finally(() => { this.saving = null; });
      return this.saving;
    }

    async commitRevision() {
      let proj = this.state.currentProject || await this.createNewProject({ preserveDraft: true });
      if (!proj || !await this.persistUnsavedStems(proj.id)) return false;
      const freshRes = await fetch(`/api/audio/editor/projects/${encodeURIComponent(proj.id)}`);
      if (freshRes.ok) proj = (await freshRes.json()).project || proj;

      const title = this.el('input-project-title')?.value?.trim() || proj.title;
      const tempo = Number(this.el('input-tempo')?.value) || 120;
      const operations = [
        ...this.pendingTrackRemovals(proj),
        { type: 'rename', title },
        { type: 'setTempo', tempo },
        { type: 'setMaster', masterGainDb: this.state.masterGainDb, targetLufs: this.state.targetLufs },
        ...this.state.tracks.filter((t) => t.persisted).map((t) => ({
          type: 'setChannelStrip',
          trackId: t.id,
          config: {
            name: t.name, role: t.role, gainDb: t.gainDb, pan: t.pan, hpf: t.hpf, ducking: t.ducking,
            muted: t.muted, solo: t.solo, eqLowDb: t.eqLowDb, eqMidDb: t.eqMidDb, eqHighDb: t.eqHighDb,
            compRatio: t.compRatio, reverbMix: t.reverbMix, distortionMode: t.distortionMode, driveDb: t.driveDb,
          },
        })),
      ];
      const res = await fetch(`/api/audio/editor/projects/${encodeURIComponent(proj.id)}/operations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: proj.id, baseRevision: proj.revision || 1, operations }),
      });
      if (!res.ok) { this.setStatus('Failed to save revision.', true); return false; }
      const data = await res.json();
      if (data.project) await this.applyServerProjectState(data.project);
      await this.fetchProjectsList();
      this.setStatus(`Saved revision ${data.project?.revision || ''}.`);
      return true;
    }
};
