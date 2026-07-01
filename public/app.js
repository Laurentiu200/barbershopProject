'use strict';

// ─── Utilities ────────────────────────────────────────────────────────────

function toast(msg, type = 'info') {
    const c = document.getElementById('toast-container');
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.textContent = msg;
    t.onclick = () => t.remove();
    c.appendChild(t);
    setTimeout(() => t.remove(), 4000);
}

function scrollToSection(id) {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
}

function showGallery(id) {
    document.querySelectorAll('#Interior, #momentefaine').forEach(el => {
        el.style.display = 'none';
    });
    const target = document.getElementById(id);
    if (target) target.style.display = 'flex';
}

// ─── Auth state ───────────────────────────────────────────────────────────

let currentUser = null;

async function checkAuth() {
    try {
        const data = await fetch('/api/auth/me').then(r => r.json());
        currentUser = data.user || null;
    } catch {
        currentUser = null;
    }
    updateNav();
    updateBookingForm();
}

function updateNav() {
    const navAuth    = document.getElementById('nav-auth');
    const headerAuth = document.getElementById('header-auth');
    const menuItem   = document.getElementById('menu-auth-item');

    if (currentUser) {
        const isStylist = currentUser.role === 'stylist';
        const dashLink  = isStylist
            ? '<a href="/dashboard" class="nav-auth-link">Dashboard</a>'
            : '<a href="/my-reservations" class="nav-auth-link">Programările mele</a>';
        const profileLink = isStylist ? '' : '<a href="#" class="nav-auth-link nav-profile-link">Profilul meu</a>';
        const logoutBtn   = '<a href="#" class="nav-auth-link nav-logout">Deconectare</a>';
        const html = `${dashLink}${profileLink}${logoutBtn}`;

        if (navAuth)    navAuth.innerHTML    = html;
        if (headerAuth) headerAuth.innerHTML = `<span class="nav-auth-name">${currentUser.name}</span>${html}`;
        if (menuItem)   menuItem.innerHTML   = dashLink;
    } else {
        const html = '<a href="/login" class="nav-auth-link">Autentificare</a>';
        if (navAuth)    navAuth.innerHTML    = html;
        if (headerAuth) headerAuth.innerHTML = html;
        if (menuItem)   menuItem.innerHTML   = '<a href="/login">Autentificare</a>';
    }

    // Logout handlers
    document.querySelectorAll('.nav-logout').forEach(btn => {
        btn.addEventListener('click', async e => {
            e.preventDefault();
            await fetch('/api/auth/logout', { method: 'POST' });
            window.location.reload();
        });
    });

    // Profile modal trigger
    document.querySelectorAll('.nav-profile-link').forEach(btn => {
        btn.addEventListener('click', e => {
            e.preventDefault();
            openProfileModal();
        });
    });
}

// ─── Profile modal ────────────────────────────────────────────────────────────

function openProfileModal() {
    const modal = document.getElementById('profile-modal');
    if (!modal || !currentUser) return;
    document.getElementById('profile-name').value = currentUser.name || '';
    document.getElementById('profile-phone').value = currentUser.phone || '';
    document.getElementById('profile-current-password').value = '';
    document.getElementById('profile-new-password').value = '';
    document.getElementById('profile-error').textContent = '';
    modal.classList.add('open');
}

function closeProfileModal() {
    const modal = document.getElementById('profile-modal');
    if (modal) modal.classList.remove('open');
}

(function initProfileModal() {
    const modal = document.getElementById('profile-modal');
    if (!modal) return;
    document.getElementById('profile-modal-close').addEventListener('click', closeProfileModal);
    document.getElementById('profile-cancel').addEventListener('click', closeProfileModal);
    modal.addEventListener('click', e => { if (e.target === modal) closeProfileModal(); });

    document.getElementById('profile-save').addEventListener('click', async () => {
        const name            = document.getElementById('profile-name').value.trim();
        const phone           = document.getElementById('profile-phone').value.trim();
        const currentPassword = document.getElementById('profile-current-password').value;
        const newPassword     = document.getElementById('profile-new-password').value;
        const errorEl         = document.getElementById('profile-error');
        const saveBtn         = document.getElementById('profile-save');

        errorEl.textContent = '';
        if (!name) { errorEl.textContent = 'Numele este obligatoriu'; return; }

        const body = { name, phone };
        if (newPassword) { body.currentPassword = currentPassword; body.newPassword = newPassword; }

        saveBtn.disabled = true;
        try {
            const data = await fetch('/api/auth/profile', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body)
            }).then(r => r.json());

            if (data.error) { errorEl.textContent = data.error; return; }
            currentUser = data.user;
            closeProfileModal();
            toast('Profilul a fost actualizat cu succes!', 'success');
            updateNav();
        } finally {
            saveBtn.disabled = false;
        }
    });
})();

// ─── Booking form ─────────────────────────────────────────────────────────

function updateBookingForm() {
    const gate = document.getElementById('auth-gate');
    const form = document.getElementById('booking-form');
    if (!gate || !form) return;

    form.style.display = 'block';
    if (currentUser) {
        gate.style.display = 'none';
        prefillForm(form);
    } else {
        gate.style.display = 'block';
    }
}

function prefillForm(form) {
    if (!currentUser) return;
    const emailEl = form.querySelector('[name="email"]');
    if (emailEl) emailEl.value = currentUser.email || '';
    const phoneEl = form.querySelector('[name="phone"]');
    if (phoneEl && currentUser.phone) phoneEl.value = currentUser.phone;
    // Split name into Nume / Prenume
    const parts = (currentUser.name || '').trim().split(/\s+/);
    const numeEl   = form.querySelector('[name="name"]');
    const prenumeEl = form.querySelector('[name="prenume"]');
    if (numeEl   && parts.length >= 1) numeEl.value   = parts[0];
    if (prenumeEl && parts.length >= 2) prenumeEl.value = parts.slice(1).join(' ');
}

// ─── Date picker → available time slots ───────────────────────────────────

const datePicker = document.getElementById('datePicker');
const timePicker = document.getElementById('timePicker');

if (datePicker && timePicker) {
    // Block past dates
    datePicker.min = new Date().toISOString().slice(0, 10);

    datePicker.addEventListener('change', async () => {
        const date = datePicker.value;
        if (!date) return;

        // Sunday check (day=0)
        const dayOfWeek = new Date(date + 'T12:00:00').getDay();
        if (dayOfWeek === 0) {
            timePicker.innerHTML = '<option value="">Duminica suntem închiși</option>';
            return;
        }

        timePicker.innerHTML = '<option value="">Se încarcă...</option>';
        timePicker.disabled = true;
        try {
            const data = await fetch(`/api/available-times?date=${date}`).then(r => r.json());
            if (!data.times || data.times.length === 0) {
                timePicker.innerHTML = '<option value="">Toate orele sunt ocupate</option>';
            } else {
                timePicker.innerHTML =
                    '<option value="">Alege ora</option>' +
                    data.times.map(t => `<option value="${t}">${t}</option>`).join('');
            }
        } catch {
            timePicker.innerHTML = '<option value="">Eroare. Încearcă din nou.</option>';
        } finally {
            timePicker.disabled = false;
        }
    });
}

// ─── Booking form submit ───────────────────────────────────────────────────

const bookingForm = document.getElementById('booking-form');
if (bookingForm) {
    bookingForm.addEventListener('submit', async e => {
        e.preventDefault();
        const msg    = document.getElementById('booking-msg');
        const submit = document.getElementById('booking-submit');

        msg.textContent = '';
        msg.className   = 'booking-msg';
        msg.style.display = 'none';
        submit.disabled = true;
        submit.value    = 'Se trimite...';

        const fd   = new FormData(bookingForm);
        const body = {
            name:    fd.get('name'),
            prenume: fd.get('prenume'),
            email:   fd.get('email'),
            phone:   fd.get('phone'),
            date:    fd.get('date'),
            time:    fd.get('time'),
            service: fd.get('service')
        };

        try {
            const data = await fetch('/api/reservations', {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify(body)
            }).then(r => r.json());

            if (data.error) {
                msg.textContent = data.error;
                msg.classList.add('error');
                msg.style.display = 'block';
            } else {
                msg.textContent = '✓ Programarea ta a fost înregistrată cu succes! Te vom contacta în scurt timp pentru confirmare.';
                msg.classList.add('success');
                msg.style.display = 'block';
                bookingForm.reset();
                if (timePicker) timePicker.innerHTML = '<option value="">Alege întâi data</option>';
                prefillForm(bookingForm);
            }
        } catch {
            msg.textContent = 'Eroare de rețea. Încearcă din nou.';
            msg.classList.add('error');
            msg.style.display = 'block';
        } finally {
            submit.disabled = false;
            submit.value    = 'Confirmă Programarea';
        }
    });
}

// ─── Hamburger menu ───────────────────────────────────────────────────────

const meniu = document.getElementById('meniu');
document.getElementById('deschideMeniu')?.addEventListener('click', () => {
    if (meniu) meniu.style.display = 'block';
});
document.getElementById('inchideMeniu')?.addEventListener('click', () => {
    if (meniu) meniu.style.display = 'none';
});

// Close menu when a nav link is clicked so the scroll target is visible
document.querySelectorAll('#menuinfo1 a').forEach(link => {
    link.addEventListener('click', () => {
        if (meniu) meniu.style.display = 'none';
    });
});

// ─── Init ─────────────────────────────────────────────────────────────────

checkAuth();
