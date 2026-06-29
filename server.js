'use strict';

const express     = require('express');
const session     = require('express-session');
const bcrypt      = require('bcryptjs');
const path        = require('path');
const fs          = require('fs');
const multer      = require('multer');
const swaggerUi   = require('swagger-ui-express');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        if (file.mimetype.startsWith('image/')) cb(null, true);
        else cb(new Error('Doar imagini sunt acceptate'));
    }
});

const app  = express();
const PORT = process.env.PORT || 3000;

// ─── Data layer (JSON files) ───────────────────────────────────────────────

const DATA_DIR         = path.join(__dirname, 'data');
const USERS_FILE       = path.join(DATA_DIR, 'users.json');
const RESERVATIONS_FILE = path.join(DATA_DIR, 'reservations.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function load(file) {
    if (!fs.existsSync(file)) return [];
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; }
}

function save(file, data) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function nextId(arr) {
    return arr.length ? Math.max(...arr.map(x => x.id)) + 1 : 1;
}

// ─── Seed default stylist account ─────────────────────────────────────────

(function seedAdmin() {
    const users = load(USERS_FILE);
    if (!users.some(u => u.role === 'stylist')) {
        users.push({
            id: nextId(users),
            name: 'Padre Admin',
            email: 'admin@padres.ro',
            phone: '0769976598',
            password: bcrypt.hashSync('padres2024', 10),
            role: 'stylist',
            createdAt: new Date().toISOString()
        });
        save(USERS_FILE, users);
        console.log('Cont stylist creat → admin@padres.ro / padres2024');
    }
})();

// ─── Middleware ────────────────────────────────────────────────────────────

app.use(express.json());
app.use(session({
    secret: process.env.SESSION_SECRET || 'padres-barber-secret-2024',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 7 * 24 * 60 * 60 * 1000, httpOnly: true }
}));
app.use(express.static(path.join(__dirname, 'public')));

// ─── Page routes ──────────────────────────────────────────────────────────

app.get('/login',           (_req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.get('/dashboard',       (_req, res) => res.sendFile(path.join(__dirname, 'public', 'dashboard.html')));
app.get('/my-reservations', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'my-reservations.html')));
app.get('/hairstyle',       (_req, res) => res.sendFile(path.join(__dirname, 'public', 'hairstyle.html')));

// ─── Auth guards ──────────────────────────────────────────────────────────

function authRequired(req, res, next) {
    if (!req.session.userId) return res.status(401).json({ error: 'Neautentificat' });
    next();
}

function stylistRequired(req, res, next) {
    if (!req.session.userId) return res.status(401).json({ error: 'Neautentificat' });
    const u = load(USERS_FILE).find(x => x.id === req.session.userId);
    if (!u || u.role !== 'stylist') return res.status(403).json({ error: 'Acces interzis' });
    req.currentUser = u;
    next();
}

// ─── Auth API ─────────────────────────────────────────────────────────────

app.get('/api/auth/me', (req, res) => {
    if (!req.session.userId) return res.json({ user: null });
    const u = load(USERS_FILE).find(x => x.id === req.session.userId);
    if (!u) return res.json({ user: null });
    const { password, ...safe } = u;
    res.json({ user: safe });
});

app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) return res.json({ error: 'Email și parola sunt obligatorii' });
    const users = load(USERS_FILE);
    const u = users.find(x => x.email.toLowerCase() === email.toLowerCase());
    if (!u || !bcrypt.compareSync(password, u.password))
        return res.json({ error: 'Email sau parolă incorectă' });
    req.session.userId = u.id;
    const { password: _, ...safe } = u;
    res.json({ user: safe });
});

app.post('/api/auth/register', (req, res) => {
    const { name, email, phone, password } = req.body || {};
    if (!name || !email || !password)
        return res.json({ error: 'Câmpurile obligatorii lipsesc' });
    if (password.length < 6)
        return res.json({ error: 'Parola trebuie să aibă minim 6 caractere' });
    const users = load(USERS_FILE);
    if (users.some(x => x.email.toLowerCase() === email.toLowerCase()))
        return res.json({ error: 'Există deja un cont cu acest email' });
    const newUser = {
        id: nextId(users),
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: (phone || '').trim(),
        password: bcrypt.hashSync(password, 10),
        role: 'user',
        createdAt: new Date().toISOString()
    };
    users.push(newUser);
    save(USERS_FILE, users);
    req.session.userId = newUser.id;
    const { password: _, ...safe } = newUser;
    res.json({ user: safe });
});

app.post('/api/auth/logout', (req, res) => {
    req.session.destroy(() => res.json({ ok: true }));
});

app.put('/api/auth/profile', authRequired, (req, res) => {
    const { name, phone, currentPassword, newPassword } = req.body || {};
    const users = load(USERS_FILE);
    const idx = users.findIndex(x => x.id === req.session.userId);
    if (idx === -1) return res.json({ error: 'Utilizatorul nu a fost găsit' });

    if (name && name.trim()) users[idx].name = name.trim();
    if (phone !== undefined) users[idx].phone = phone.trim();

    if (newPassword) {
        if (newPassword.length < 6)
            return res.json({ error: 'Parola nouă trebuie să aibă minim 6 caractere' });
        if (!currentPassword || !bcrypt.compareSync(currentPassword, users[idx].password))
            return res.json({ error: 'Parola actuală este incorectă' });
        users[idx].password = bcrypt.hashSync(newPassword, 10);
    }

    save(USERS_FILE, users);
    const { password: _, ...safe } = users[idx];
    res.json({ user: safe });
});

// ─── Time slots ───────────────────────────────────────────────────────────

function buildSlots(dateStr) {
    const day = new Date(dateStr + 'T12:00:00').getDay(); // 0=Sun,6=Sat
    if (day === 0) return []; // closed Sunday
    const [startMin, endMin] = day === 6
        ? [11 * 60, 18 * 60 + 30]   // Saturday 11:00–18:30
        : [9  * 60, 18 * 60 + 30];  // Mon–Fri  09:00–18:30
    const slots = [];
    for (let m = startMin; m <= endMin; m += 30) {
        slots.push(
            `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
        );
    }
    return slots;
}

app.get('/api/available-times', (req, res) => {
    const { date } = req.query;
    if (!date) return res.json({ times: [] });
    const taken = new Set(
        load(RESERVATIONS_FILE)
            .filter(r => r.date === date && r.status !== 'cancelled')
            .map(r => r.time)
    );
    res.json({ times: buildSlots(date).filter(t => !taken.has(t)) });
});



// ─── User: make & view own reservations ───────────────────────────────────

app.post('/api/reservations', authRequired, (req, res) => {
    const { name, prenume, email, phone, date, time, service } = req.body || {};
    if (!name || !prenume || !email || !phone || !date || !time || !service)
        return res.json({ error: 'Toate câmpurile sunt obligatorii' });

    const today = new Date().toISOString().slice(0, 10);
    if (date < today)
        return res.json({ error: 'Nu poți face o programare pentru o dată trecută' });

    if (!buildSlots(date).includes(time))
        return res.json({ error: 'Ora selectată nu este validă pentru această zi' });

    const reservations = load(RESERVATIONS_FILE);
    if (reservations.some(r => r.date === date && r.time === time && r.status !== 'cancelled'))
        return res.json({ error: 'Intervalul orar este deja rezervat. Alege altă oră.' });

    const newRes = {
        id: nextId(reservations),
        userId: req.session.userId,
        name: name.trim(), prenume: prenume.trim(),
        email: email.trim(), phone: phone.trim(),
        date, time, service,
        status: 'pending',
        notes: '',
        createdAt: new Date().toISOString()
    };
    reservations.push(newRes);
    save(RESERVATIONS_FILE, reservations);
    res.json({ reservation: newRes });
});

app.get('/api/my-reservations', authRequired, (req, res) => {
    const list = load(RESERVATIONS_FILE)
        .filter(r => r.userId === req.session.userId)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ reservations: list });
});

// ─── Stylist: manage all reservations ─────────────────────────────────────

app.get('/api/admin/reservations', stylistRequired, (req, res) => {
    let list = load(RESERVATIONS_FILE);
    const { date, status } = req.query;
    if (date)   list = list.filter(r => r.date   === date);
    if (status) list = list.filter(r => r.status === status);
    list.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    res.json({ reservations: list });
});

// Full update (edit modal)
app.put('/api/admin/reservations/:id', stylistRequired, (req, res) => {
    const id = Number(req.params.id);
    const reservations = load(RESERVATIONS_FILE);
    const idx = reservations.findIndex(r => r.id === id);
    if (idx === -1) return res.json({ error: 'Programarea nu a fost găsită' });

    const allowed = ['name', 'prenume', 'email', 'phone', 'date', 'time', 'service', 'status', 'notes'];
    for (const field of allowed) {
        if (req.body[field] !== undefined) reservations[idx][field] = req.body[field];
    }
    save(RESERVATIONS_FILE, reservations);
    res.json({ reservation: reservations[idx] });
});

// Quick status change (approve / cancel buttons)
app.patch('/api/admin/reservations/:id/status', stylistRequired, (req, res) => {
    const id = Number(req.params.id);
    const { status } = req.body || {};
    if (!['confirmed', 'cancelled', 'pending'].includes(status))
        return res.json({ error: 'Status invalid' });
    const reservations = load(RESERVATIONS_FILE);
    const idx = reservations.findIndex(r => r.id === id);
    if (idx === -1) return res.json({ error: 'Programarea nu a fost găsită' });
    reservations[idx].status = status;
    save(RESERVATIONS_FILE, reservations);
    res.json({ reservation: reservations[idx] });
});

// Quick comment save
app.patch('/api/admin/reservations/:id/notes', stylistRequired, (req, res) => {
    const id = Number(req.params.id);
    const { notes } = req.body || {};
    const reservations = load(RESERVATIONS_FILE);
    const idx = reservations.findIndex(r => r.id === id);
    if (idx === -1) return res.json({ error: 'Programarea nu a fost găsită' });
    reservations[idx].notes = notes || '';
    save(RESERVATIONS_FILE, reservations);
    res.json({ reservation: reservations[idx] });
});

app.delete('/api/admin/reservations/:id', stylistRequired, (req, res) => {
    const id = Number(req.params.id);
    let reservations = load(RESERVATIONS_FILE);
    const idx = reservations.findIndex(r => r.id === id);
    if (idx === -1) return res.json({ error: 'Programarea nu a fost găsită' });
    reservations.splice(idx, 1);
    save(RESERVATIONS_FILE, reservations);
    res.json({ ok: true });
});

// ─── Hairstyle AI ─────────────────────────────────────────────────────────

app.post('/api/admin/hairstyle', stylistRequired, upload.single('image'), async (req, res) => {
    if (!req.file) return res.json({ error: 'Nicio imagine selectată' });

    const token = process.env.REPLICATE_API_TOKEN;
    if (!token) return res.json({ error: 'REPLICATE_API_TOKEN nu este configurat pe server' });

    try {
        const { default: Replicate } = await import('replicate');
        const replicate = new Replicate({ auth: token });

        const blob = new Blob([req.file.buffer], { type: req.file.mimetype });

        const input = {
            gender:           req.body.gender     || 'none',
            haircut:          req.body.haircut     || 'Random',
            hair_color:       req.body.hair_color  || 'Random',
            input_image:      blob,
            aspect_ratio:     'match_input_image',
            output_format:    'png',
            safety_tolerance: 2
        };

        const output = await replicate.run('flux-kontext-apps/change-haircut', { input });

        let url;
        if (output && typeof output.url === 'function') {
            url = output.url().toString();
        } else if (Array.isArray(output) && output.length > 0) {
            const first = output[0];
            url = typeof first?.url === 'function' ? first.url().toString() : String(first);
        } else {
            url = String(output);
        }

        res.json({ url });
    } catch (err) {
        console.error('[hairstyle]', err.message);
        res.json({ error: err.message || 'Eroare la generarea imaginii' });
    }
});

// ─── Swagger ──────────────────────────────────────────────────────────────

const swaggerSpec = {
    openapi: '3.0.3',
    info: {
        title: "Padre's Barber API",
        version: '1.0.0',
        description: 'REST API for the Padre\'s Barber Shop booking application. Authentication is session-based (cookie). Log in via `POST /api/auth/login` first, then all subsequent requests carry the session cookie automatically.'
    },
    servers: [{ url: `http://localhost:${PORT}`, description: 'Local dev server' }],
    tags: [
        { name: 'Auth',         description: 'Login, register, logout, profile' },
        { name: 'Slots',        description: 'Available time slots' },
        { name: 'Reservations', description: 'User reservation management' },
        { name: 'Admin',        description: 'Stylist-only reservation management' },
        { name: 'AI',           description: 'Hairstyle AI generation' }
    ],
    components: {
        schemas: {
            User: {
                type: 'object',
                properties: {
                    id:        { type: 'integer', example: 2 },
                    name:      { type: 'string',  example: 'Andrei Popescu' },
                    email:     { type: 'string',  format: 'email', example: 'user@padres.ro' },
                    phone:     { type: 'string',  example: '0769976598' },
                    role:      { type: 'string',  enum: ['user', 'stylist'], example: 'user' },
                    createdAt: { type: 'string',  format: 'date-time' }
                }
            },
            Reservation: {
                type: 'object',
                properties: {
                    id:        { type: 'integer', example: 1 },
                    userId:    { type: 'integer', example: 2 },
                    name:      { type: 'string',  example: 'Laurentiu' },
                    prenume:   { type: 'string',  example: 'Borza' },
                    email:     { type: 'string',  format: 'email', example: 'laurentiu@yahoo.com' },
                    phone:     { type: 'string',  example: '0724980721' },
                    date:      { type: 'string',  format: 'date', example: '2026-09-12' },
                    time:      { type: 'string',  example: '12:00' },
                    service:   { type: 'string',  example: 'Tuns fain și aranjat' },
                    status:    { type: 'string',  enum: ['pending', 'confirmed', 'cancelled'], example: 'pending' },
                    notes:     { type: 'string',  example: '' },
                    createdAt: { type: 'string',  format: 'date-time' }
                }
            },
            Error: {
                type: 'object',
                properties: {
                    error: { type: 'string', example: 'Mesaj de eroare' }
                }
            }
        }
    },
    paths: {
        '/api/auth/me': {
            get: {
                tags: ['Auth'],
                summary: 'Get current session user',
                responses: {
                    200: {
                        description: 'Current user or null',
                        content: { 'application/json': { schema: {
                            type: 'object',
                            properties: { user: { oneOf: [{ $ref: '#/components/schemas/User' }, { type: 'null' }] } }
                        }}}
                    }
                }
            }
        },
        '/api/auth/login': {
            post: {
                tags: ['Auth'],
                summary: 'Login with email and password',
                requestBody: {
                    required: true,
                    content: { 'application/json': { schema: {
                        type: 'object',
                        required: ['email', 'password'],
                        properties: {
                            email:    { type: 'string', format: 'email', example: 'user@padres.ro' },
                            password: { type: 'string', example: 'parola123' }
                        }
                    }}}
                },
                responses: {
                    200: {
                        description: 'Login result (check for `error` field on failure)',
                        content: { 'application/json': { schema: {
                            oneOf: [
                                { type: 'object', properties: { user: { $ref: '#/components/schemas/User' } } },
                                { $ref: '#/components/schemas/Error' }
                            ]
                        }}}
                    }
                }
            }
        },
        '/api/auth/register': {
            post: {
                tags: ['Auth'],
                summary: 'Register a new user account',
                requestBody: {
                    required: true,
                    content: { 'application/json': { schema: {
                        type: 'object',
                        required: ['name', 'email', 'password'],
                        properties: {
                            name:     { type: 'string', example: 'Ion Ionescu' },
                            email:    { type: 'string', format: 'email', example: 'ion@example.com' },
                            phone:    { type: 'string', example: '0721000000' },
                            password: { type: 'string', minLength: 6, example: 'secret123' }
                        }
                    }}}
                },
                responses: {
                    200: {
                        description: 'Registration result (check for `error` field on failure)',
                        content: { 'application/json': { schema: {
                            oneOf: [
                                { type: 'object', properties: { user: { $ref: '#/components/schemas/User' } } },
                                { $ref: '#/components/schemas/Error' }
                            ]
                        }}}
                    }
                }
            }
        },
        '/api/auth/logout': {
            post: {
                tags: ['Auth'],
                summary: 'Destroy the current session',
                responses: {
                    200: {
                        description: 'Always succeeds',
                        content: { 'application/json': { schema: {
                            type: 'object', properties: { ok: { type: 'boolean', example: true } }
                        }}}
                    }
                }
            }
        },
        '/api/auth/profile': {
            put: {
                tags: ['Auth'],
                summary: 'Update name, phone or password of the logged-in user',
                requestBody: {
                    required: true,
                    content: { 'application/json': { schema: {
                        type: 'object',
                        properties: {
                            name:            { type: 'string', example: 'Andrei Popescu' },
                            phone:           { type: 'string', example: '0769000000' },
                            currentPassword: { type: 'string', description: 'Required only when changing password' },
                            newPassword:     { type: 'string', minLength: 6, description: 'Required only when changing password' }
                        }
                    }}}
                },
                responses: {
                    200: {
                        description: 'Updated user or error',
                        content: { 'application/json': { schema: {
                            oneOf: [
                                { type: 'object', properties: { user: { $ref: '#/components/schemas/User' } } },
                                { $ref: '#/components/schemas/Error' }
                            ]
                        }}}
                    },
                    401: { description: 'Not authenticated' }
                }
            }
        },
        '/api/available-times': {
            get: {
                tags: ['Slots'],
                summary: 'List available 30-min time slots for a date',
                description: 'Sunday → closed (empty list). Saturday: 11:00–18:30. Mon–Fri: 09:00–18:30. Already-booked (non-cancelled) slots are excluded.',
                parameters: [{
                    name: 'date', in: 'query', required: true, schema: { type: 'string', format: 'date' },
                    description: 'Date in YYYY-MM-DD format', example: '2026-09-12'
                }],
                responses: {
                    200: {
                        description: 'Array of available time strings',
                        content: { 'application/json': { schema: {
                            type: 'object',
                            properties: { times: { type: 'array', items: { type: 'string', example: '09:00' } } }
                        }}}
                    }
                }
            }
        },
        '/api/reservations': {
            post: {
                tags: ['Reservations'],
                summary: 'Create a new reservation (must be logged in)',
                requestBody: {
                    required: true,
                    content: { 'application/json': { schema: {
                        type: 'object',
                        required: ['name', 'prenume', 'email', 'phone', 'date', 'time', 'service'],
                        properties: {
                            name:    { type: 'string', example: 'Laurentiu' },
                            prenume: { type: 'string', example: 'Borza' },
                            email:   { type: 'string', format: 'email', example: 'laurentiu@yahoo.com' },
                            phone:   { type: 'string', example: '0724980721' },
                            date:    { type: 'string', format: 'date', example: '2026-09-12' },
                            time:    { type: 'string', example: '12:00' },
                            service: { type: 'string', example: 'Tuns fain și aranjat' }
                        }
                    }}}
                },
                responses: {
                    200: {
                        description: 'Created reservation or error',
                        content: { 'application/json': { schema: {
                            oneOf: [
                                { type: 'object', properties: { reservation: { $ref: '#/components/schemas/Reservation' } } },
                                { $ref: '#/components/schemas/Error' }
                            ]
                        }}}
                    },
                    401: { description: 'Not authenticated' }
                }
            }
        },
        '/api/my-reservations': {
            get: {
                tags: ['Reservations'],
                summary: "List logged-in user's own reservations (newest first)",
                responses: {
                    200: {
                        description: 'List of reservations',
                        content: { 'application/json': { schema: {
                            type: 'object',
                            properties: { reservations: { type: 'array', items: { $ref: '#/components/schemas/Reservation' } } }
                        }}}
                    },
                    401: { description: 'Not authenticated' }
                }
            }
        },
        '/api/admin/reservations': {
            get: {
                tags: ['Admin'],
                summary: 'List all reservations — stylist only',
                parameters: [
                    { name: 'date',   in: 'query', schema: { type: 'string', format: 'date' }, description: 'Filter by date' },
                    { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'confirmed', 'cancelled'] }, description: 'Filter by status' }
                ],
                responses: {
                    200: {
                        description: 'All reservations sorted by date+time',
                        content: { 'application/json': { schema: {
                            type: 'object',
                            properties: { reservations: { type: 'array', items: { $ref: '#/components/schemas/Reservation' } } }
                        }}}
                    },
                    401: { description: 'Not authenticated' },
                    403: { description: 'Not a stylist' }
                }
            }
        },
        '/api/admin/reservations/{id}': {
            put: {
                tags: ['Admin'],
                summary: 'Full update of a reservation — stylist only',
                parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
                requestBody: {
                    required: true,
                    content: { 'application/json': { schema: {
                        type: 'object',
                        properties: {
                            name:    { type: 'string' },
                            prenume: { type: 'string' },
                            email:   { type: 'string', format: 'email' },
                            phone:   { type: 'string' },
                            date:    { type: 'string', format: 'date' },
                            time:    { type: 'string' },
                            service: { type: 'string' },
                            status:  { type: 'string', enum: ['pending', 'confirmed', 'cancelled'] },
                            notes:   { type: 'string' }
                        }
                    }}}
                },
                responses: {
                    200: {
                        description: 'Updated reservation or error',
                        content: { 'application/json': { schema: {
                            oneOf: [
                                { type: 'object', properties: { reservation: { $ref: '#/components/schemas/Reservation' } } },
                                { $ref: '#/components/schemas/Error' }
                            ]
                        }}}
                    },
                    401: { description: 'Not authenticated' },
                    403: { description: 'Not a stylist' }
                }
            },
            delete: {
                tags: ['Admin'],
                summary: 'Delete a reservation permanently — stylist only',
                parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
                responses: {
                    200: {
                        description: 'Deletion result',
                        content: { 'application/json': { schema: {
                            oneOf: [
                                { type: 'object', properties: { ok: { type: 'boolean', example: true } } },
                                { $ref: '#/components/schemas/Error' }
                            ]
                        }}}
                    },
                    401: { description: 'Not authenticated' },
                    403: { description: 'Not a stylist' }
                }
            }
        },
        '/api/admin/reservations/{id}/status': {
            patch: {
                tags: ['Admin'],
                summary: 'Quick status change — stylist only',
                parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
                requestBody: {
                    required: true,
                    content: { 'application/json': { schema: {
                        type: 'object',
                        required: ['status'],
                        properties: { status: { type: 'string', enum: ['pending', 'confirmed', 'cancelled'] } }
                    }}}
                },
                responses: {
                    200: {
                        description: 'Updated reservation or error',
                        content: { 'application/json': { schema: {
                            oneOf: [
                                { type: 'object', properties: { reservation: { $ref: '#/components/schemas/Reservation' } } },
                                { $ref: '#/components/schemas/Error' }
                            ]
                        }}}
                    },
                    401: { description: 'Not authenticated' },
                    403: { description: 'Not a stylist' }
                }
            }
        },
        '/api/admin/reservations/{id}/notes': {
            patch: {
                tags: ['Admin'],
                summary: 'Save a note on a reservation — stylist only',
                parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
                requestBody: {
                    required: true,
                    content: { 'application/json': { schema: {
                        type: 'object',
                        properties: { notes: { type: 'string', example: 'Client fidel, preferă tunsoare scurtă' } }
                    }}}
                },
                responses: {
                    200: {
                        description: 'Updated reservation or error',
                        content: { 'application/json': { schema: {
                            oneOf: [
                                { type: 'object', properties: { reservation: { $ref: '#/components/schemas/Reservation' } } },
                                { $ref: '#/components/schemas/Error' }
                            ]
                        }}}
                    },
                    401: { description: 'Not authenticated' },
                    403: { description: 'Not a stylist' }
                }
            }
        },
        '/api/admin/hairstyle': {
            post: {
                tags: ['AI'],
                summary: 'Generate an AI hairstyle preview — stylist only',
                description: 'Sends the uploaded photo to the Replicate `flux-kontext-apps/change-haircut` model and returns the generated image URL. Requires `REPLICATE_API_TOKEN` env var on the server.',
                requestBody: {
                    required: true,
                    content: { 'multipart/form-data': { schema: {
                        type: 'object',
                        required: ['image'],
                        properties: {
                            image:      { type: 'string', format: 'binary', description: 'Image file (max 10 MB, images only)' },
                            gender:     { type: 'string', example: 'male', description: 'Default: none' },
                            haircut:    { type: 'string', example: 'Fade', description: 'Default: Random' },
                            hair_color: { type: 'string', example: 'Black', description: 'Default: Random' }
                        }
                    }}}
                },
                responses: {
                    200: {
                        description: 'Generated image URL or error',
                        content: { 'application/json': { schema: {
                            oneOf: [
                                { type: 'object', properties: { url: { type: 'string', format: 'uri', example: 'https://replicate.delivery/...image.png' } } },
                                { $ref: '#/components/schemas/Error' }
                            ]
                        }}}
                    },
                    401: { description: 'Not authenticated' },
                    403: { description: 'Not a stylist' }
                }
            }
        }
    }
};

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.get('/swagger.json', (_req, res) => res.json(swaggerSpec));

fs.writeFileSync(
    path.join(__dirname, 'swagger.json'),
    JSON.stringify(swaggerSpec, null, 2),
    'utf8'
);

// ─── Start ─────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
    console.log(`Padre's Barber → http://localhost:${PORT}`);
    console.log(`Swagger UI      → http://localhost:${PORT}/api-docs`);
    console.log(`Swagger JSON    → http://localhost:${PORT}/swagger.json`);
});
