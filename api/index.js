import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';

let ready;
function init(sql) {
  return ready ||= (async () => {
    await sql`create table if not exists users(id serial primary key, login text unique not null, ten text not null, sdt text default '', email text default '', donvi text default '', chucdanh text default '', pass text not null, role text not null default 'staff', locked boolean not null default false)`;
    await sql`create table if not exists events(id serial primary key, ngay date not null, gio text not null, buoi text not null, coquan text default '', noidung text not null, diadiem text default '', chutri text default '', thanhphan text default '', phancong text default '')`;
    await sql`alter table events add column if not exists loai text not null default 'ttcu'`;
    await sql`create table if not exists notices(id serial primary key, tieude text not null, noidung text default '', pdf text, tenpdf text, tao timestamptz default now())`;
  })().catch(e => { ready = null; throw e; });
}
const hash = (p, s = crypto.randomBytes(16).toString('hex')) => s + ':' + crypto.scryptSync(p, s, 32).toString('hex');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const sign = d => crypto.createHmac('sha256', process.env.SESSION_SECRET).update(d).digest('base64url');
const fail = (m, c = 400) => { throw Object.assign(new Error(m), { c }); };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!process.env.DATABASE_URL || !process.env.SESSION_SECRET) fail('Chưa cấu hình DATABASE_URL hoặc SESSION_SECRET', 500);
    const sql = neon(process.env.DATABASE_URL);
    await init(sql);
    const b = req.method === 'POST' ? req.body || {} : req.query;
    const s = k => String(b[k] ?? '').trim();
    const id = Number(b.id) || 0;

    let me = null;
    const [d, sig] = String(req.headers.authorization || '').replace('Bearer ', '').split('.');
    if (d && sig && same(sig, sign(d))) {
      const t = JSON.parse(Buffer.from(d, 'base64url'));
      if (t.exp > Date.now()) [me = null] = await sql`select id,ten,role from users where id=${t.id} and not locked`;
    }
    const need = admin => { if (!me) fail('Vui lòng đăng nhập lại', 401); if (admin && me.role !== 'admin') fail('Chỉ người quản trị được thực hiện', 403); };
    if (req.method !== 'POST' && !['week', 'notices', 'pdf'].includes(b.action)) fail('Không hợp lệ', 405);

    switch (b.action) {
      case 'week':
        return res.json(await sql`select *, to_char(ngay,'YYYY-MM-DD') ngay from events where ngay between ${s('from')}::date and ${s('from')}::date + 6 and loai = ${s('loai') === 'phuong' ? 'phuong' : 'ttcu'} order by events.ngay, gio`);
      case 'notices':
        return res.json(await sql`select id,tieude,noidung,tenpdf,to_char(tao at time zone 'Asia/Ho_Chi_Minh','DD/MM/YYYY HH24:MI') tao from notices order by id desc limit 30`);
      case 'pdf': {
        const [n] = await sql`select pdf from notices where id=${id}`;
        if (!n?.pdf) fail('Không có tệp', 404);
        res.setHeader('Content-Type', 'application/pdf');
        return res.send(Buffer.from(n.pdf, 'base64'));
      }
      case 'login': {
        const login = s('login').toLowerCase(), pw = String(b.pass || '');
        const [c] = await sql`select count(*)::int n from users`;
        if (!c.n && login === 'admin' && pw && pw === process.env.ADMIN_PASSWORD)
          await sql`insert into users(login,ten,pass,role) values('admin','Người quản trị',${hash(pw)},'admin') on conflict do nothing`;
        const [u] = await sql`select * from users where login=${login}`;
        if (!u || u.locked || !same(hash(pw, u.pass.split(':')[0]), u.pass)) {
          await new Promise(r => setTimeout(r, 800));
          fail('Sai tài khoản, mật khẩu hoặc tài khoản bị khóa', 401);
        }
        const data = Buffer.from(JSON.stringify({ id: u.id, exp: Date.now() + 7 * 864e5 })).toString('base64url');
        return res.json({ token: data + '.' + sign(data), ten: u.ten, role: u.role });
      }
      case 'saveEvent': {
        need();
        if (!/^\d{4}-\d\d-\d\d$/.test(s('ngay')) || !/^([01]\d|2[0-3])g[0-5]\d$/.test(s('gio')) || !['Sáng', 'Chiều', 'Tối'].includes(s('buoi')) || !s('noidung')) fail('Kiểm tra lại ngày, giờ, buổi và nội dung');
        const v = ['ngay', 'gio', 'buoi', 'coquan', 'noidung', 'diadiem', 'chutri', 'thanhphan', 'phancong'].map(s);
        const loai = s('loai') === 'phuong' ? 'phuong' : 'ttcu';
        if (id) await sql`update events set ngay=${v[0]},gio=${v[1]},buoi=${v[2]},coquan=${v[3]},noidung=${v[4]},diadiem=${v[5]},chutri=${v[6]},thanhphan=${v[7]},phancong=${v[8]},loai=${loai} where id=${id}`;
        else await sql`insert into events(ngay,gio,buoi,coquan,noidung,diadiem,chutri,thanhphan,phancong,loai) values(${v[0]},${v[1]},${v[2]},${v[3]},${v[4]},${v[5]},${v[6]},${v[7]},${v[8]},${loai})`;
        break;
      }
      case 'delEvent': need(); await sql`delete from events where id=${id}`; break;
      case 'saveNotice': {
        need();
        if (!s('tieude')) fail('Nhập tiêu đề');
        const pdf = b.pdf || null;
        if (pdf && (pdf.length > 4e6 || !Buffer.from(pdf.slice(0, 8), 'base64').toString().startsWith('%PDF'))) fail('Chỉ nhận tệp PDF tối đa 3 MB');
        if (id) await sql`update notices set tieude=${s('tieude')},noidung=${s('noidung')},pdf=coalesce(${pdf},pdf),tenpdf=coalesce(${s('tenpdf') || null},tenpdf) where id=${id}`;
        else await sql`insert into notices(tieude,noidung,pdf,tenpdf) values(${s('tieude')},${s('noidung')},${pdf},${s('tenpdf') || null})`;
        break;
      }
      case 'delNotice': need(); await sql`delete from notices where id=${id}`; break;
      case 'users': need(true); return res.json(await sql`select id,login,ten,sdt,email,donvi,chucdanh,role,locked from users order by id`);
      case 'saveUser': {
        need(true);
        const login = s('login').toLowerCase(), pw = String(b.pass || ''), role = s('role') === 'admin' ? 'admin' : 'staff';
        if (!login || !s('ten') || (!id && !pw) || (pw && pw.length < 8)) fail('Cần tên đăng nhập, họ tên, mật khẩu từ 8 ký tự');
        if (id === me.id && role !== 'admin') fail('Không thể tự bỏ quyền quản trị');
        const p = pw ? hash(pw) : null;
        try {
          if (id) await sql`update users set login=${login},ten=${s('ten')},sdt=${s('sdt')},email=${s('email')},donvi=${s('donvi')},chucdanh=${s('chucdanh')},role=${role},pass=coalesce(${p},pass) where id=${id}`;
          else await sql`insert into users(login,ten,sdt,email,donvi,chucdanh,role,pass) values(${login},${s('ten')},${s('sdt')},${s('email')},${s('donvi')},${s('chucdanh')},${role},${p})`;
        } catch (e) { if (e.code === '23505') fail('Tên đăng nhập đã tồn tại'); throw e; }
        break;
      }
      case 'lockUser': case 'delUser':
        need(true);
        if (id === me.id) fail('Không thể khóa hoặc xóa chính mình');
        if (b.action === 'delUser') await sql`delete from users where id=${id}`;
        else await sql`update users set locked = not locked where id=${id}`;
        break;
      default: fail('Không hợp lệ');
    }
    res.json({ ok: true });
  } catch (e) {
    if (!e.c) console.error(e);
    res.status(e.c || 500).json({ error: e.c ? e.message : 'Lỗi máy chủ' });
  }
}
