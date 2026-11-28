"use client";
// Place ce fichier dans app/page.jsx (App Router). Aucune dépendance : CSS inclus, données sauvegardées dans le navigateur.
import { useEffect, useMemo, useRef, useState } from "react";
import "leaflet/dist/leaflet.css"; // npm install leaflet

const PAYERS = ["CB", "ESP", "CV"]; // Carte bancaire, Espèces, Chèques-Vacances
const PAYER_LABEL = { CB: "Carte bancaire", ESP: "Espèces", CV: "Chèques-Vacances" };
const uid = () => Math.random().toString(36).slice(2, 9);
const eur = (n) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(n || 0);
const num = (v) => Number(v) || 0;

const flight = (from, to) => ({ id: uid(), from, to, dep: "00:00", arr: "00:00", num: "", bag: "25 kg", payer: "CB", price: 0, paid: false });
const day = () => ({ id: uid(), city: "", kms: 0, hotel: "", addr: "", hPrice: 0, hPayer: "CB", hPaid: false, acts: [] });

const initial = {
  title: "USA", year: 2027, start: "2027-01-30", budget: 0, cur: "USD", rate: 1.1, rateDate: "",
  flights: [flight("Paris (CDG)", "Miami"), flight("Miami", "Paris (CDG)")],
  cars: [{ id: uid(), name: "", payer: "CB", price: 0, paid: false }],
  days: Array.from({ length: 10 }, day),
};

const CURS = ["USD", "CAD", "GBP", "CHF", "JPY", "AUD", "MXN", "NZD", "THB", "TRY", "ZAR"];
const hav = (a, b) => { const r = Math.PI / 180, x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };

function TripMap({ stops }) {
  const el = useRef(null), map = useRef(null), layer = useRef(null);
  useEffect(() => {
    let off = false;
    (async () => {
      const mod = await import("leaflet"); const L = mod.default || mod;
      if (off || !el.current) return;
      if (!map.current) {
        map.current = L.map(el.current, { scrollWheelZoom: false }).setView([30, 0], 2);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(map.current);
        layer.current = L.layerGroup().addTo(map.current);
      }
      layer.current.clearLayers();
      const pts = stops.map((s) => [s.lat, s.lng]);
      if (pts.length > 1) L.polyline(pts, { color: "#1f6fb5", weight: 3, dashArray: "6 8" }).addTo(layer.current);
      stops.forEach((s) => {
        const tip = document.createElement("span"); tip.textContent = s.city;
        L.marker([s.lat, s.lng], { icon: L.divIcon({ className: "pin", html: `<span>${s.a === s.b ? s.a : s.a + "-" + s.b}</span>`, iconSize: [36, 28], iconAnchor: [18, 14] }) }).bindTooltip(tip).addTo(layer.current);
      });
      if (pts.length) map.current.fitBounds(pts, { padding: [40, 40], maxZoom: 9 });
    })();
    return () => { off = true; };
  }, [stops]);
  useEffect(() => () => { map.current?.remove(); map.current = null; }, []);
  return <div ref={el} className="map" role="img" aria-label="Carte de l'itinéraire" />;
}

export default function Page() {
  const [t, setT] = useState(initial);
  const [ready, setReady] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    try { const s = localStorage.getItem("trip-manager"); if (s) setT({ ...initial, ...JSON.parse(s) }); } catch {}
    setReady(true);
  }, []);
  useEffect(() => { if (ready) try { localStorage.setItem("trip-manager", JSON.stringify(t)); } catch {} }, [t, ready]);

  const [msg, setMsg] = useState("");
  const toEur = (price, loc) => (loc ? num(price) / (t.rate || 1) : num(price));
  const loc$ = (n) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: t.cur || "USD", maximumFractionDigits: 0 }).format(n || 0);

  const fetchRate = async (cur = t.cur) => {
    try {
      const r = await fetch(`https://api.frankfurter.dev/v1/latest?base=EUR&symbols=${cur}`);
      const j = await r.json(); const rate = j.rates?.[cur]; if (!rate) throw 0;
      setT((p) => (p.cur === cur ? { ...p, rate, rateDate: j.date } : p)); setMsg("");
    } catch { setMsg("Taux indisponible : saisissez-le à la main."); }
  };
  useEffect(() => { if (ready) fetchRate(); }, [ready, t.cur]); // eslint-disable-line

  const locate = async () => {
    const cache = {}, miss = []; let n = 0;
    for (const d of t.days) {
      const city = d.city.trim();
      if (!city || (d.geoFor === d.city && d.lat != null)) continue;
      if (!(city in cache)) {
        setMsg(`Recherche de « ${city} »…`);
        if (n++) await new Promise((r) => setTimeout(r, 1100)); // limite Nominatim : 1 requête/s
        try { const j = await (await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(city)}`)).json(); cache[city] = j[0] ? { lat: +j[0].lat, lng: +j[0].lon } : null; } catch { cache[city] = null; }
        if (!cache[city]) miss.push(city);
      }
      const c = cache[city];
      upd("days", d.id, c ? { ...c, geoFor: d.city } : { lat: null, geoFor: d.city });
    }
    setMsg(miss.length ? `Ville introuvable : ${[...new Set(miss)].join(", ")}. Précisez (ex. « Miami, USA »).` : "");
  };
  const estimateKm = () => setT((p) => { let prev = null; return { ...p, days: p.days.map((d) => {
    const ok = d.lat != null && d.geoFor === d.city; let out = d;
    if (ok && prev && !num(d.kms) && (prev.lat !== d.lat || prev.lng !== d.lng)) out = { ...d, kms: Math.round(hav(prev, d) * 1.2) };
    if (ok) prev = d; return out; }) }; });

  const stops = useMemo(() => {
    const out = [];
    t.days.forEach((d, i) => {
      if (d.lat == null || d.geoFor !== d.city || !d.city.trim()) return;
      const l = out[out.length - 1];
      if (l && l.lat === d.lat && l.lng === d.lng && l.b === i) { l.b = i + 1; return; }
      out.push({ lat: d.lat, lng: d.lng, city: d.city, a: i + 1, b: i + 1 });
    });
    return out;
  }, [t.days]);

  const setDays = (v) => {
    const len = t.days.length, n = Math.max(1, Math.min(60, parseInt(v) || len));
    if (n === len) return;
    if (n < len) {
      const lost = t.days.slice(n).filter((d) => d.city || d.hotel || num(d.hPrice) || d.acts.length);
      if (lost.length && !confirm(`Supprimer ${len - n} jour(s), dont ${lost.length} déjà rempli(s) ?`)) return;
    }
    setT((p) => ({ ...p, days: n < p.days.length ? p.days.slice(0, n) : [...p.days, ...Array.from({ length: n - p.days.length }, day)] }));
  };
  const set = (k, v) => setT((p) => ({ ...p, [k]: v }));
  const upd = (key, id, patch) => setT((p) => ({ ...p, [key]: p[key].map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const del = (key, id) => setT((p) => ({ ...p, [key]: p[key].filter((x) => x.id !== id) }));
  const updAct = (dId, aId, patch) => setT((p) => ({ ...p, days: p.days.map((d) => d.id === dId ? { ...d, acts: d.acts.map((a) => (a.id === aId ? { ...a, ...patch } : a)) } : d) }));

  const dateOf = (i) => { const d = new Date(t.start + "T12:00:00"); d.setDate(d.getDate() + i); return d; };
  const fmtDate = (d) => d.toLocaleDateString("fr-FR", { weekday: "long", day: "2-digit", month: "short" });

  const S = useMemo(() => {
    const items = [
      ...t.days.map((d) => ({ c: "Hôtels", p: toEur(d.hPrice, d.hLoc), pay: d.hPayer, paid: d.hPaid })),
      ...t.flights.map((f) => ({ c: "Vols", p: toEur(f.price, f.loc), pay: f.payer, paid: f.paid })),
      ...t.cars.map((c) => ({ c: "Voiture", p: toEur(c.price, c.loc), pay: c.payer, paid: c.paid })),
      ...t.days.flatMap((d) => d.acts.map((a) => ({ c: "Loisirs", p: toEur(a.price, a.loc), pay: a.payer, paid: a.paid }))),
    ];
    const sum = (f) => items.filter(f).reduce((s, i) => s + i.p, 0);
    const total = sum(() => true), unpaid = sum((i) => !i.paid);
    return {
      cats: ["Hôtels", "Vols", "Voiture", "Loisirs"].map((c) => [c, sum((i) => i.c === c)]),
      payers: PAYERS.map((p) => [p, sum((i) => i.pay === p)]),
      total, unpaid, paid: total - unpaid,
      kms: t.days.reduce((s, d) => s + num(d.kms), 0),
      nights: t.days.filter((d) => d.hotel.trim()).length,
    };
  }, [t]);

  const exportJson = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(t, null, 2)], { type: "application/json" }));
    a.download = `voyage-${t.title || "export"}-${t.year}.json`; a.click();
  };
  const importJson = (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    f.text().then((x) => { try { setT({ ...initial, ...JSON.parse(x) }); } catch { alert("Fichier invalide : choisissez un export JSON de cette page."); } });
    e.target.value = "";
  };
  const reset = () => { if (confirm("Effacer tout le voyage et repartir d'un modèle vide ?")) setT({ ...initial, flights: [flight("", ""), flight("", "")], days: Array.from({ length: 7 }, day) }); };

  const pct = t.budget > 0 ? Math.min(100, (S.total / t.budget) * 100) : 0;
  const over = t.budget > 0 && S.total > t.budget;

  const Payer = ({ v, on }) => (
    <select className="in sm" value={v} onChange={(e) => on(e.target.value)} aria-label="Moyen de paiement">
      {PAYERS.map((p) => <option key={p} value={p}>{p}</option>)}
    </select>
  );
  const Price = ({ v, on, loc, onLoc }) => (
    <span className="pwrap">
      <input className="in price" type="number" min="0" step="0.01" value={v || ""} placeholder="0" onChange={(e) => on(e.target.value)} aria-label="Prix" />
      <button type="button" className={"cur" + (loc ? " on" : "")} onClick={() => onLoc(!loc)} title={`Basculer entre € et ${t.cur}`}>{loc ? t.cur : "€"}</button>
    </span>
  );
  const Paid = ({ v, on }) => <label className={"paid" + (v ? " ok" : "")}><input type="checkbox" checked={v} onChange={(e) => on(e.target.checked)} />{v ? "Payé" : "À payer"}</label>;

  return (
    <main className="wrap">
      <style>{css}</style>

      <header className="top">
        <div>
          <input className="title" value={t.title} onChange={(e) => set("title", e.target.value)} aria-label="Destination" />
          <p className="sub">{t.days.length} jours, du {fmtDate(dateOf(0))} au {fmtDate(dateOf(t.days.length - 1))} · {S.nights} nuits réservées · {S.kms} km</p>
        </div>
        <div className="fields">
          <label>Jours<input key={t.days.length} className="in sm" type="number" min="1" max="60" defaultValue={t.days.length} onBlur={(e) => { setDays(e.target.value); e.target.value = t.days.length; }} onKeyDown={(e) => e.key === "Enter" && e.target.blur()} /></label>
          <label>Départ<input className="in" type="date" value={t.start} onChange={(e) => setT((p) => ({ ...p, start: e.target.value, year: Number(e.target.value.slice(0, 4)) || p.year }))} /></label>
          <label>Budget<input className="in price" type="number" min="0" value={t.budget || ""} placeholder="0 €" onChange={(e) => set("budget", num(e.target.value))} /></label>
        </div>
      </header>

      <div className="fx">
        <label>Devise du séjour<select className="in sm" value={t.cur} onChange={(e) => set("cur", e.target.value)}>{CURS.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label>1 € =<input className="in price" type="number" min="0" step="0.0001" value={t.rate || ""} onChange={(e) => set("rate", num(e.target.value))} /></label>
        <button className="add small" onClick={() => fetchRate()}>Actualiser le taux</button>
        <p>{t.cur}{t.rateDate ? ` · taux du ${new Date(t.rateDate).toLocaleDateString("fr-FR")}` : ""}. Sur chaque prix, le bouton « € / {t.cur} » choisit la devise saisie ; les totaux sont convertis en euros.</p>
      </div>

      <div className="grid">
        <div className="main">
          <section>
            <h2>Vols</h2>
            {t.flights.map((f, i) => (
              <div className="card flight" key={f.id}>
                <div className="route">
                  <input className="in" placeholder="Départ" value={f.from} onChange={(e) => upd("flights", f.id, { from: e.target.value })} />
                  <span className="arrow" aria-hidden>✈</span>
                  <input className="in" placeholder="Arrivée" value={f.to} onChange={(e) => upd("flights", f.id, { to: e.target.value })} />
                  <span className="tag">{i === 0 ? "Aller" : i === t.flights.length - 1 ? "Retour" : "Escale"}</span>
                </div>
                <div className="row">
                  <label>Décolle<input className="in sm" type="time" value={f.dep} onChange={(e) => upd("flights", f.id, { dep: e.target.value })} /></label>
                  <label>Atterrit<input className="in sm" type="time" value={f.arr} onChange={(e) => upd("flights", f.id, { arr: e.target.value })} /></label>
                  <label>N° de vol<input className="in sm" value={f.num} onChange={(e) => upd("flights", f.id, { num: e.target.value })} /></label>
                  <label>Bagage<input className="in sm" value={f.bag} onChange={(e) => upd("flights", f.id, { bag: e.target.value })} /></label>
                  <label>Prix<Price v={f.price} on={(v) => upd("flights", f.id, { price: v })} loc={f.loc} onLoc={(v) => upd("flights", f.id, { loc: v })} /></label>
                  <label>Payé avec<Payer v={f.payer} on={(v) => upd("flights", f.id, { payer: v })} /></label>
                  <Paid v={f.paid} on={(v) => upd("flights", f.id, { paid: v })} />
                  {t.flights.length > 1 && <button className="x" onClick={() => del("flights", f.id)} aria-label="Supprimer le vol">×</button>}
                </div>
              </div>
            ))}
            <button className="add" onClick={() => setT((p) => ({ ...p, flights: [...p.flights, flight("", "")] }))}>Ajouter un vol</button>
          </section>

          <section>
            <h2>Voiture</h2>
            {t.cars.map((c) => (
              <div className="card" key={c.id}>
                <div className="row">
                  <label className="grow">Loueur / modèle<input className="in" value={c.name} onChange={(e) => upd("cars", c.id, { name: e.target.value })} /></label>
                  <label>Prix<Price v={c.price} on={(v) => upd("cars", c.id, { price: v })} loc={c.loc} onLoc={(v) => upd("cars", c.id, { loc: v })} /></label>
                  <label>Payé avec<Payer v={c.payer} on={(v) => upd("cars", c.id, { payer: v })} /></label>
                  <Paid v={c.paid} on={(v) => upd("cars", c.id, { paid: v })} />
                  <button className="x" onClick={() => del("cars", c.id)} aria-label="Supprimer la voiture">×</button>
                </div>
              </div>
            ))}
            <button className="add" onClick={() => setT((p) => ({ ...p, cars: [...p.cars, { id: uid(), name: "", payer: "CB", price: 0, paid: false }] }))}>Ajouter une location</button>
          </section>

          <section>
            <h2>Carte</h2>
            <div className="row mapbtn">
              <button className="add small" onClick={locate}>Localiser les villes</button>
              <button className="add small" onClick={estimateKm}>Estimer les km manquants</button>
            </div>
            {msg && <p className="hint2">{msg}</p>}
            <p className="hint2">{stops.length ? "Km estimés à vol d'oiseau +20 %, à ajuster." : "Renseignez les villes puis cliquez sur « Localiser les villes »."}</p>
            <TripMap stops={stops} />
          </section>

          <section>
            <h2>Itinéraire jour par jour ({t.days.length} jours)</h2>
            {t.days.map((d, i) => (
              <article className="card dayc" key={d.id}>
                <header className="dayh">
                  <strong>Jour {i + 1} · {fmtDate(dateOf(i))}</strong>
                  <input className="in city" placeholder="Ville" value={d.city} onChange={(e) => upd("days", d.id, { city: e.target.value })} />
                  <label className="km"><input className="in sm" type="number" min="0" value={d.kms || ""} placeholder="0" onChange={(e) => upd("days", d.id, { kms: e.target.value })} aria-label="Kilomètres" />km</label>
                  <button className="x" onClick={() => del("days", d.id)} aria-label="Supprimer le jour">×</button>
                </header>
                <div className="row">
                  <label className="grow">Hôtel<input className="in" value={d.hotel} onChange={(e) => upd("days", d.id, { hotel: e.target.value })} /></label>
                  <label className="grow">Adresse<input className="in" value={d.addr} onChange={(e) => upd("days", d.id, { addr: e.target.value })} /></label>
                  <label>Prix<Price v={d.hPrice} on={(v) => upd("days", d.id, { hPrice: v })} loc={d.hLoc} onLoc={(v) => upd("days", d.id, { hLoc: v })} /></label>
                  <label>Payé avec<Payer v={d.hPayer} on={(v) => upd("days", d.id, { hPayer: v })} /></label>
                  <Paid v={d.hPaid} on={(v) => upd("days", d.id, { hPaid: v })} />
                </div>
                {d.acts.map((a) => (
                  <div className="row act" key={a.id}>
                    <input className="in grow" placeholder="À faire : visite, restaurant…" value={a.t} onChange={(e) => updAct(d.id, a.id, { t: e.target.value })} />
                    <Price v={a.price} on={(v) => updAct(d.id, a.id, { price: v })} loc={a.loc} onLoc={(v) => updAct(d.id, a.id, { loc: v })} />
                    <Payer v={a.payer} on={(v) => updAct(d.id, a.id, { payer: v })} />
                    <Paid v={a.paid} on={(v) => updAct(d.id, a.id, { paid: v })} />
                    <button className="x" onClick={() => setT((p) => ({ ...p, days: p.days.map((x) => x.id === d.id ? { ...x, acts: x.acts.filter((y) => y.id !== a.id) } : x) }))} aria-label="Supprimer l'activité">×</button>
                  </div>
                ))}
                <button className="add small" onClick={() => setT((p) => ({ ...p, days: p.days.map((x) => x.id === d.id ? { ...x, acts: [...x.acts, { id: uid(), t: "", price: 0, payer: "CB", paid: false }] } : x) }))}>Ajouter une activité</button>
              </article>
            ))}
            <button className="add" onClick={() => setT((p) => ({ ...p, days: [...p.days, day()] }))}>Ajouter un jour</button>
          </section>
        </div>

        <aside className="side">
          <div className="sum">
            <p className="lbl">Total du voyage</p>
            <p className="big">{eur(S.total)}</p>
            <p className="hint">≈ {loc$(S.total * t.rate)} · reste {loc$(S.unpaid * t.rate)} à payer</p>
            {t.budget > 0 && (
              <>
                <div className="bar" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><i className={over ? "over" : ""} style={{ width: pct + "%" }} /></div>
                <p className="hint">{over ? `Dépassement de ${eur(S.total - t.budget)}` : `Reste ${eur(t.budget - S.total)} sur ${eur(t.budget)}`}</p>
              </>
            )}
            <dl>
              {S.cats.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{eur(v)}</dd></div>)}
            </dl>
            <dl className="split">
              <div><dt>Déjà payé</dt><dd>{eur(S.paid)}</dd></div>
              <div className="warn"><dt>Reste à payer</dt><dd>{eur(S.unpaid)}</dd></div>
            </dl>
            <p className="lbl">Par moyen de paiement</p>
            <dl>
              {S.payers.map(([k, v]) => <div key={k}><dt>{PAYER_LABEL[k]}</dt><dd>{eur(v)}</dd></div>)}
            </dl>
            <div className="tools">
              <button onClick={exportJson}>Exporter</button>
              <button onClick={() => fileRef.current?.click()}>Importer</button>
              <button onClick={() => window.print()}>Imprimer</button>
              <button className="ghost" onClick={reset}>Tout effacer</button>
              <input ref={fileRef} type="file" accept="application/json" hidden onChange={importJson} />
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}

const css = `
:root{--ink:#14304f;--blue:#1f6fb5;--sky:#dbe9f6;--mist:#f1f5f9;--line:#d3dde8;--ok:#1b8a5a;--warn:#c76b00;--bad:#c0392b}
*{box-sizing:border-box}
body{margin:0;background:var(--mist);color:var(--ink);font-family:"Avenir Next","Segoe UI",system-ui,sans-serif}
.wrap{max-width:1180px;margin:0 auto;padding:28px 20px 80px}
.top{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;flex-wrap:wrap;margin-bottom:24px}
.title{font:800 clamp(2.2rem,6vw,3.6rem)/1 inherit;font-family:inherit;color:var(--blue);background:none;border:0;border-bottom:2px dashed transparent;padding:0;width:100%;max-width:520px}
.title:hover,.title:focus{border-color:var(--line);outline:none}
.sub{margin:6px 0 0;color:#5a7089}
.fields{display:flex;gap:14px}
label{display:flex;flex-direction:column;gap:3px;font-size:.78rem;color:#5a7089}
.in{font:inherit;font-size:.95rem;color:var(--ink);background:#fff;border:1px solid var(--line);border-radius:6px;padding:7px 9px;min-width:0;width:100%}
.in:focus,select:focus,button:focus-visible,.paid:focus-within{outline:2px solid var(--blue);outline-offset:1px}
.in.sm{width:96px}.in.price{width:104px}
.grid{display:grid;grid-template-columns:1fr 310px;gap:28px;align-items:start}
h2{font-size:1.15rem;margin:30px 0 12px;padding-left:10px;border-left:4px solid var(--blue)}
.card{background:#fff;border:1px solid var(--line);border-radius:8px;padding:14px;margin-bottom:10px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin-top:10px}
.row:first-child{margin-top:0}
.grow{flex:1 1 170px}
.route{display:flex;gap:10px;align-items:center}
.route .in{font-weight:600}
.arrow{color:var(--blue)}
.tag{background:var(--sky);color:var(--blue);border-radius:4px;padding:3px 9px;font-size:.8rem;font-weight:600;white-space:nowrap}
.dayc{border-left:4px solid var(--blue)}
.dayh{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:6px}
.dayh strong{min-width:200px}.dayh strong::first-letter{text-transform:uppercase}
.city{flex:1 1 160px;font-weight:600}
.km{flex-direction:row;align-items:center;gap:6px}
.km .in{width:80px}
.act{padding-top:8px;border-top:1px dashed var(--line)}
.act .in.grow{flex:1 1 200px}
.paid{flex-direction:row;align-items:center;gap:6px;padding:7px 10px;border:1px solid var(--line);border-radius:6px;cursor:pointer;color:var(--warn);background:#fff7ec;white-space:nowrap}
.paid.ok{color:var(--ok);background:#e9f7f0}
.paid input{accent-color:var(--ok)}
.x{margin-left:auto;border:0;background:none;color:#8aa0b6;font-size:1.4rem;line-height:1;cursor:pointer;padding:2px 8px;border-radius:6px}
.x:hover{background:#fdecea;color:var(--bad)}
.add{border:1px dashed var(--blue);background:none;color:var(--blue);border-radius:6px;padding:8px 14px;font:inherit;font-weight:600;cursor:pointer}
.add:hover{background:var(--sky)}
.add.small{margin-top:10px;font-size:.85rem;padding:5px 10px}
.side{position:sticky;top:20px}
.sum{background:var(--ink);color:#fff;border-radius:10px;padding:22px}
.lbl{margin:0 0 4px;font-size:.8rem;color:#a9c3de}
.big{margin:0 0 12px;font-size:2.3rem;font-weight:800;letter-spacing:-.02em}
.bar{height:8px;background:#ffffff26;border-radius:4px;overflow:hidden}
.bar i{display:block;height:100%;background:#6fc3a0;transition:width .3s}
.bar i.over{background:#ff8a7a}
.hint{font-size:.85rem;color:#a9c3de;margin:6px 0 0}
dl{margin:14px 0}
dl div{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid #ffffff1c;font-size:.92rem}
dt{color:#c9dcee}dd{margin:0;font-weight:700}
.split .warn dd{color:#ffc27a}
.tools{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:18px}
.tools button{border:0;border-radius:6px;padding:9px;font:inherit;font-weight:600;background:#fff;color:var(--ink);cursor:pointer}
.tools .ghost{background:none;color:#ffb3a8;border:1px solid #ffffff33}
.pwrap{display:flex}
.pwrap .in.price{width:80px;border-radius:6px 0 0 6px;border-right:0}
.cur{border:1px solid var(--line);background:var(--mist);color:var(--ink);border-radius:0 6px 6px 0;padding:0 8px;font:600 .8rem inherit;font-family:inherit;cursor:pointer;min-width:42px}
.cur.on{background:var(--blue);color:#fff;border-color:var(--blue)}
.fx{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;background:#fff;border:1px solid var(--line);border-radius:8px;padding:12px 14px;margin-bottom:22px}
.fx p{margin:0;flex:1 1 260px;font-size:.82rem;color:#5a7089}
.hint2{font-size:.85rem;color:#5a7089;margin:8px 0}
.map{height:400px;border:1px solid var(--line);border-radius:8px;z-index:0}
.pin{background:none;border:0}
.pin span{display:grid;place-items:center;width:100%;height:100%;border-radius:14px;background:var(--blue);color:#fff;font:700 .75rem system-ui;border:2px solid #fff;box-shadow:0 1px 4px #0005}
@media(max-width:900px){.grid{grid-template-columns:1fr}.side{position:static;order:-1}}
@media print{.add,.x,.tools,.fx button,.mapbtn{display:none}body{background:#fff}.grid{grid-template-columns:1fr 240px}.side{position:static}}
`;
