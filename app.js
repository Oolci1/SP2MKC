(function () {
  'use strict';

  // ===================== CONFIG =====================
  const API_BASE = (window.SCHOOL_API_BASE || '').replace(/\/$/, '');

  // ===================== STATE =====================
  const state = {
    token: null,
    posts: { wpis: [], konkurs: [], wywiadowka: [] },
    teachers: []
  };

  // ===================== UTILS =====================
  function qs(sel, root = document) { return root.querySelector(sel); }
  function qsa(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else {
        node.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const child of [].concat(children)) {
      if (child == null) continue;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    return d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    return d.toLocaleString('pl-PL', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function isExpired(expiresAt) {
    if (!expiresAt) return false;
    return new Date(expiresAt).getTime() < Date.now();
  }

  // ===================== TOKEN STORAGE =====================
  const TOKEN_KEY = 'school_auth_token';

  function loadToken() {
    return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
  }
  function saveToken(token, remember) {
    if (remember) {
      localStorage.setItem(TOKEN_KEY, token);
      sessionStorage.removeItem(TOKEN_KEY);
    } else {
      sessionStorage.setItem(TOKEN_KEY, token);
      localStorage.removeItem(TOKEN_KEY);
    }
  }
  function clearToken() {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  }

  // ===================== API CLIENT =====================
  const apiClient = {
    async login(password) {
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Nieprawidłowe hasło');
      }
      const data = await res.json();
      return data.token;
    },

    async request(method, path, body) {
      const headers = {};
      if (state.token) headers['Authorization'] = `Bearer ${state.token}`;
      let fetchBody;
      if (body instanceof FormData) {
        fetchBody = body;
      } else if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        fetchBody = JSON.stringify(body);
      }
      const res = await fetch(`${API_BASE}${path}`, { method, headers, body: fetchBody });
      if (res.status === 401) {
        handleUnauthorized();
        throw new Error('Sesja wygasła');
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      return res.json();
    },

    getPosts(type) {
      return this.request('GET', `/api/posts${type ? `?type=${type}` : ''}`);
    },
    createPost(data) { return this.request('POST', '/api/posts', data); },
    updatePost(id, data) { return this.request('PATCH', `/api/posts/${id}`, data); },
    deletePost(id) { return this.request('DELETE', `/api/posts/${id}`); },

    getTeachers() { return this.request('GET', '/api/teachers'); },
    createTeacher(data) { return this.request('POST', '/api/teachers', data); },
    updateTeacher(id, data) { return this.request('PATCH', `/api/teachers/${id}`, data); },
    deleteTeacher(id) { return this.request('DELETE', `/api/teachers/${id}`); },

    uploadImage(file) {
      const fd = new FormData();
      fd.append('image', file);
      return this.request('POST', '/api/upload', fd);
    }
  };

  function handleUnauthorized() {
    clearToken();
    state.token = null;
    qs('#mainView').classList.add('hidden');
    const lv = qs('#loginView');
    lv.classList.remove('hidden', 'fade-out');
    lv.style.opacity = '1';
  }

  // ===================== MODAL SYSTEM =====================
  function openModal(contentNode) {
    closeModal();
    const overlay = el('div', {
      class: 'modal-overlay',
      onClick: (e) => { if (e.target === overlay) closeModal(); }
    });
    overlay.appendChild(el('div', { class: 'modal' }, [contentNode]));
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    const existing = qs('.modal-overlay');
    if (existing) existing.remove();
    document.body.style.overflow = '';
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  // ===================== LOGIN =====================
  function bindLogin() {
    const form = qs('#loginForm');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = qs('#passwordInput').value;
      const remember = qs('#rememberMe').checked;
      const errEl = qs('#loginError');
      errEl.textContent = '';
      try {
        const token = await apiClient.login(pw);
        saveToken(token, remember);
        state.token = token;
        const lv = qs('#loginView');
        lv.classList.add('fade-out');
        setTimeout(() => {
          lv.classList.add('hidden');
          qs('#mainView').classList.remove('hidden');
          initMain();
        }, 400);
      } catch (err) {
        errEl.textContent = err.message || 'Błąd logowania';
      }
    });
  }

  // ===================== MAIN INIT =====================
  // ===================== MAIN INIT =====================
  function initMain() {
    bindTabs();
    bindFab();
    bindAddTeacherBtn();
    loadDziennikFrame();
    loadAll();
  }

  function bindTabs() {
    qsa('.tab').forEach(tab => {
      tab.addEventListener('click', () => {
        qsa('.tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        const key = tab.dataset.tab;
        qsa('.tab-panel').forEach(p => p.classList.remove('active'));
        qs(`#tab-${key}`).classList.add('active');

        if (key === 'dziennik') {
          loadDziennikFrame();
        }
      });
    });
  }

  function loadDziennikFrame() {
    const frame = qs('#dziennikFrame');
    if (!frame) return;
    const target = frame.dataset.src || 'https://classdobo.onrender.com/';
    if (!frame.getAttribute('src')) {
      frame.setAttribute('src', target);
    }
  }

  function bindFab() {
    const button = qs('#fab');
    if (button) button.addEventListener('click', openAddModal);
  }

  function bindAddTeacherBtn() {
    const button = qs('#addTeacherBtn');
    if (button) button.addEventListener('click', () => openTeacherForm(null));
  }

  // ===================== DATA LOADING =====================
  async function loadAll() {
    try {
      const [posts, teachers] = await Promise.all([
        apiClient.getPosts(),
        apiClient.getTeachers()
      ]);
      state.posts.wpis = posts.filter(p => p.type === 'wpis');
      state.posts.konkurs = posts.filter(p => p.type === 'konkurs');
      state.posts.wywiadowka = posts.filter(p => p.type === 'wywiadowka');
      state.teachers = teachers;
      renderAll();
    } catch (err) {
      console.error(err);
      alert('Nie udało się wczytać danych: ' + err.message);
    }
  }

  async function reloadPosts() {
    try {
      const posts = await apiClient.getPosts();
      state.posts.wpis = posts.filter(p => p.type === 'wpis');
      state.posts.konkurs = posts.filter(p => p.type === 'konkurs');
      state.posts.wywiadowka = posts.filter(p => p.type === 'wywiadowka');
      renderWpisy();
      renderKonkursy();
      renderWywiadowki();
    } catch (err) {
      alert('Błąd: ' + err.message);
    }
  }

  async function reloadTeachers() {
    try {
      state.teachers = await apiClient.getTeachers();
      renderTeachers();
    } catch (err) {
      alert('Błąd: ' + err.message);
    }
  }

  function renderAll() {
    renderWpisy();
    renderKonkursy();
    renderWywiadowki();
    renderTeachers();
  }

  // ===================== RENDER: WPISY =====================
  function renderWpisy() {
    const container = qs('#wpisyList');
    container.innerHTML = '';
    const items = state.posts.wpis;
    if (!items.length) {
      container.appendChild(el('p', { class: 'empty', text: 'Brak wpisów.' }));
      return;
    }
    items.forEach(post => {
      const expired = isExpired(post.expires_at);
      const metaParts = [`Dodano: ${fmtDateTime(post.created_at)}`];
      if (post.expires_at) metaParts.push(`Ważny do: ${fmtDateTime(post.expires_at)}`);
      else metaParts.push('Bez terminu ważności');

      container.appendChild(el('div', { class: `item-card${expired ? ' archival' : ''}` }, [
        el('h3', {}, [
          post.title,
          expired ? el('span', { class: 'badge-archival', text: 'Archiwalny' }) : null
        ]),
        el('div', { class: 'item-meta', text: metaParts.join('  ·  ') }),
        el('div', { class: 'item-body', text: post.content }),
        el('div', { class: 'item-actions' }, [
          el('button', {
            class: 'btn-small', text: 'Edytuj',
            onClick: () => openPostForm({ type: 'wpis', initial: post })
          }),
          el('button', {
            class: 'btn-small danger', text: 'Usuń',
            onClick: async () => {
              if (!confirm('Usunąć ten wpis?')) return;
              try { await apiClient.deletePost(post.id); await reloadPosts(); }
              catch (err) { alert('Błąd: ' + err.message); }
            }
          })
        ])
      ]));
    });
  }

  // ===================== RENDER: KONKURSY =====================
  function renderKonkursy() {
    const container = qs('#konkursyList');
    container.innerHTML = '';
    const items = state.posts.konkurs;
    if (!items.length) {
      container.appendChild(el('p', { class: 'empty', text: 'Brak konkursów.' }));
      return;
    }
    items.forEach(post => {
      const expired = isExpired(post.expires_at);
      const imgNode = post.image_url
        ? el('img', { src: post.image_url, alt: post.title, class: 'tile-image' })
        : el('div', { class: 'tile-image placeholder', text: 'Brak zdjęcia' });

      const tile = el('div', {
        class: 'tile',
        style: expired ? 'opacity:0.6;' : '',
        onClick: () => openContestDetail(post)
      }, [
        imgNode,
        el('div', { class: 'tile-content' }, [
          el('h3', {}, [
            post.title,
            expired ? el('span', { class: 'badge-archival', text: 'Archiwalny' }) : null
          ]),
          el('p', { text: post.expires_at ? `Do: ${fmtDate(post.expires_at)}` : 'Bez terminu' })
        ])
      ]);
      container.appendChild(tile);
    });
  }

  function openContestDetail(contest) {
    const content = el('div');
    content.appendChild(el('div', { class: 'modal-header' }, [
      el('h2', { text: contest.title }),
      el('button', { class: 'modal-close', text: '×', onClick: closeModal })
    ]));

    if (contest.image_url) {
      content.appendChild(el('img', {
        src: contest.image_url, alt: contest.title,
        class: 'contest-detail-image'
      }));
    }

    const body = el('div', { class: 'contest-detail-body' });
    const metaParts = [`Dodano: ${fmtDateTime(contest.created_at)}`];
    if (contest.expires_at) metaParts.push(`Ważny do: ${fmtDateTime(contest.expires_at)}`);
    body.appendChild(el('div', { class: 'item-meta', text: metaParts.join('  ·  ') }));
    body.appendChild(el('div', { class: 'item-body', text: contest.content }));

    body.appendChild(el('div', { class: 'item-actions' }, [
      el('button', {
        class: 'btn-small', text: 'Edytuj',
        onClick: () => { closeModal(); openPostForm({ type: 'konkurs', initial: contest }); }
      }),
      el('button', {
        class: 'btn-small danger', text: 'Usuń',
        onClick: async () => {
          if (!confirm('Usunąć ten konkurs?')) return;
          try { await apiClient.deletePost(contest.id); closeModal(); await reloadPosts(); }
          catch (err) { alert('Błąd: ' + err.message); }
        }
      })
    ]));

    content.appendChild(body);
    openModal(content);
  }

  // ===================== RENDER: WYWIADÓWKI =====================
  function renderWywiadowki() {
    const container = qs('#wywiadowkiList');
    container.innerHTML = '';
    const items = state.posts.wywiadowka;
    if (!items.length) {
      container.appendChild(el('p', { class: 'empty', text: 'Brak wywiadówek.' }));
      return;
    }
    items.forEach(post => {
      const expired = isExpired(post.expires_at);
      const metaParts = [`Dodano: ${fmtDateTime(post.created_at)}`];
      if (post.event_date) metaParts.push(`Termin: ${fmtDate(post.event_date)}`);
      if (post.expires_at) metaParts.push(`Ważne do: ${fmtDateTime(post.expires_at)}`);

      container.appendChild(el('div', { class: `item-card${expired ? ' archival' : ''}` }, [
        el('h3', {}, [
          post.title,
          expired ? el('span', { class: 'badge-archival', text: 'Archiwalny' }) : null
        ]),
        el('div', { class: 'item-meta', text: metaParts.join('  ·  ') }),
        el('div', { class: 'item-body', text: post.content }),
        el('div', { class: 'item-actions' }, [
          el('button', {
            class: 'btn-small', text: 'Edytuj',
            onClick: () => openPostForm({ type: 'wywiadowka', initial: post })
          }),
          el('button', {
            class: 'btn-small danger', text: 'Usuń',
            onClick: async () => {
              if (!confirm('Usunąć tę wywiadówkę?')) return;
              try { await apiClient.deletePost(post.id); await reloadPosts(); }
              catch (err) { alert('Błąd: ' + err.message); }
            }
          })
        ])
      ]));
    });
  }

  // ===================== RENDER: NAUCZYCIELE =====================
  function renderTeachers() {
    const container = qs('#teacherList');
    container.innerHTML = '';
    if (!state.teachers.length) {
      container.appendChild(el('p', { class: 'empty', text: 'Brak nauczycieli w bazie.' }));
      return;
    }
    state.teachers.forEach(t => {
      container.appendChild(el('div', { class: 'teacher-row' }, [
        el('div', {}, [
          el('div', { class: 'teacher-name', text: `${t.first_name} ${t.last_name}` }),
          el('div', { class: 'teacher-role', text: t.subject || '' })
        ]),
        el('div', { class: 'teacher-admin-actions' }, [
          el('button', {
            class: 'btn-small', text: 'Edytuj',
            onClick: () => openTeacherForm(t)
          }),
          el('button', {
            class: 'btn-small danger', text: 'Usuń',
            onClick: async () => {
              if (!confirm(`Usunąć ${t.first_name} ${t.last_name}?`)) return;
              try { await apiClient.deleteTeacher(t.id); await reloadTeachers(); }
              catch (err) { alert('Błąd: ' + err.message); }
            }
          })
        ])
      ]));
    });
  }

  // ===================== ADD MODAL (FAB) =====================
  function openAddModal() {
    const content = el('div');
    content.appendChild(el('div', { class: 'modal-header' }, [
      el('h2', { text: 'Dodaj nowy wpis' }),
      el('button', { class: 'modal-close', text: '×', onClick: closeModal })
    ]));

    const body = el('div', { class: 'modal-body' });
    body.appendChild(el('span', { class: 'category-label', text: 'Wybierz kategorię:' }));

    const cats = [
      { key: 'wpis', label: 'Wpisy' },
      { key: 'konkurs', label: 'Konkursy i wygrany' },
      { key: 'wywiadowka', label: 'Wywiadówki' },
      { key: 'teacher', label: 'Nauczyciele' }
    ];

    cats.forEach(cat => {
      body.appendChild(el('button', {
        class: 'category-btn',
        text: cat.label,
        onClick: () => {
          closeModal();
          if (cat.key === 'teacher') openTeacherForm(null);
          else openPostForm({ type: cat.key });
        }
      }));
    });

    content.appendChild(body);
    openModal(content);
  }

  // ===================== POST FORM =====================
  function openPostForm({ type, initial = {} }) {
    const isContest = type === 'konkurs';
    const isWyw = type === 'wywiadowka';
    const isEdit = !!initial.id;

    const formId = 'post-form-' + Math.random().toString(36).slice(2);
    const form = el('form', { id: formId });

    // Title
    form.appendChild(el('div', { class: 'form-field' }, [
      el('label', { text: 'Tytuł' }),
      el('input', { type: 'text', name: 'title', required: true, value: initial.title || '' })
    ]));

    // Content
    form.appendChild(el('div', { class: 'form-field' }, [
      el('label', { text: isContest ? 'Opis' : 'Treść' }),
      el('textarea', { name: 'content', required: true }, [initial.content || ''])
    ]));

    // Event date (wywiadowka)
    if (isWyw) {
      const d = initial.event_date ? String(initial.event_date).slice(0, 10) : '';
      form.appendChild(el('div', { class: 'form-field' }, [
        el('label', { text: 'Data / termin' }),
        el('input', { type: 'date', name: 'event_date', value: d })
      ]));
    }

    // Image (konkurs)
    if (isContest) {
      const field = el('div', { class: 'form-field' }, [
        el('label', { text: 'Zdjęcie (opcjonalne)' }),
        el('input', { type: 'file', name: 'image', accept: 'image/*' }),
        el('input', { type: 'hidden', name: 'image_url', value: initial.image_url || '' }),
        el('input', { type: 'hidden', name: 'image_path', value: initial.image_path || '' })
      ]);
      if (initial.image_url) {
        field.appendChild(el('img', { src: initial.image_url, class: 'preview-image', alt: '' }));
      }
      form.appendChild(field);
    }

    // Expires in days
    let expiresDays = 30;
    if (isEdit) {
      if (initial.expires_at) {
        const ms = new Date(initial.expires_at).getTime() - Date.now();
        expiresDays = ms > 0 ? Math.ceil(ms / 86400000) : 0;
      } else {
        expiresDays = 0;
      }
    }

    form.appendChild(el('div', { class: 'form-field' }, [
      el('label', { text: 'Czas ważności w dniach (0 = bez wygaśnięcia)' }),
      el('input', {
        type: 'number', name: 'expires_days',
        min: '0', max: '3650', value: String(expiresDays)
      })
    ]));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);

      const data = {
        type,
        title: (fd.get('title') || '').toString().trim(),
        content: (fd.get('content') || '').toString().trim()
      };

      if (isWyw) {
        data.event_date = fd.get('event_date') || null;
      }

      const days = parseInt(fd.get('expires_days') || '0', 10);
      data.expires_at = days > 0
        ? new Date(Date.now() + days * 86400000).toISOString()
        : null;

      if (isContest) {
        const fileInput = form.querySelector('input[name="image"]');
        if (fileInput && fileInput.files && fileInput.files[0]) {
          try {
            const up = await apiClient.uploadImage(fileInput.files[0]);
            data.image_url = up.image_url;
            data.image_path = up.image_path;
          } catch (err) {
            alert('Błąd przesyłania zdjęcia: ' + err.message);
            return;
          }
        } else {
          data.image_url = fd.get('image_url') || null;
          data.image_path = fd.get('image_path') || null;
        }
      }

      try {
        if (isEdit) await apiClient.updatePost(initial.id, data);
        else await apiClient.createPost(data);
        closeModal();
        await reloadPosts();
      } catch (err) {
        alert('Błąd zapisu: ' + err.message);
      }
    });

    // Build modal
    const content = el('div');
    content.appendChild(el('div', { class: 'modal-header' }, [
      el('h2', { text: `${isEdit ? 'Edytuj' : 'Dodaj'}: ${
        isContest ? 'konkurs' : isWyw ? 'wywiadówka' : 'wpis'
      }` }),
      el('button', { class: 'modal-close', text: '×', onClick: closeModal })
    ]));

    const body = el('div', { class: 'modal-body' });
    body.appendChild(form);
    content.appendChild(body);

    content.appendChild(el('div', { class: 'modal-actions' }, [
      el('button', { type: 'button', class: 'btn-secondary', text: 'Anuluj', onClick: closeModal }),
      el('button', { type: 'submit', class: 'btn-primary', text: isEdit ? 'Zapisz' : 'Wyślij', form: formId })
    ]));

    openModal(content);
  }

  // ===================== TEACHER FORM =====================
  function openTeacherForm(teacher) {
    const isEdit = !!teacher;
    const formId = 'teacher-form-' + Math.random().toString(36).slice(2);
    const form = el('form', { id: formId });

    form.appendChild(el('div', { class: 'form-field' }, [
      el('label', { text: 'Imię' }),
      el('input', { type: 'text', name: 'first_name', required: true, value: teacher?.first_name || '' })
    ]));

    form.appendChild(el('div', { class: 'form-field' }, [
      el('label', { text: 'Nazwisko' }),
      el('input', { type: 'text', name: 'last_name', required: true, value: teacher?.last_name || '' })
    ]));

    form.appendChild(el('div', { class: 'form-field' }, [
      el('label', { text: 'Przedmiot / rola' }),
      el('input', { type: 'text', name: 'subject', value: teacher?.subject || '' })
    ]));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const data = {
        first_name: (fd.get('first_name') || '').toString().trim(),
        last_name: (fd.get('last_name') || '').toString().trim(),
        subject: (fd.get('subject') || '').toString().trim()
      };
      try {
        if (isEdit) await apiClient.updateTeacher(teacher.id, data);
        else await apiClient.createTeacher(data);
        closeModal();
        await reloadTeachers();
      } catch (err) {
        alert('Błąd zapisu: ' + err.message);
      }
    });

    const content = el('div');
    content.appendChild(el('div', { class: 'modal-header' }, [
      el('h2', { text: isEdit ? 'Edytuj nauczyciela' : 'Dodaj nauczyciela' }),
      el('button', { class: 'modal-close', text: '×', onClick: closeModal })
    ]));

    const body = el('div', { class: 'modal-body' });
    body.appendChild(form);
    content.appendChild(body);

    content.appendChild(el('div', { class: 'modal-actions' }, [
      el('button', { type: 'button', class: 'btn-secondary', text: 'Anuluj', onClick: closeModal }),
      el('button', { type: 'submit', class: 'btn-primary', text: isEdit ? 'Zapisz' : 'Dodaj', form: formId })
    ]));

    openModal(content);
  }

  // ===================== BOOT =====================
  function boot() {
    bindLogin();

    const stored = loadToken();
    if (stored) {
      state.token = stored;
      qs('#loginView').classList.add('hidden');
      qs('#mainView').classList.remove('hidden');
      initMain();
    }
  }

  document.addEventListener('DOMContentLoaded', boot);

})();
