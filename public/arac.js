// Oyun ve yönetici sayfasının ortak araçları
export function el(ad, ozellik = {}, ...cocuk) {
  const e = document.createElement(ad);
  for (const [k, v] of Object.entries(ozellik)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...cocuk.filter((x) => x != null));
  return e;
}
export async function iste(yontem, yol, govde, kayitKodu) {
  let y;
  try {
    y = await fetch(yol, {
      method: yontem, body: govde && JSON.stringify(govde),
      headers: {
        ...(govde && { 'Content-Type': 'application/json' }),
        ...(kayitKodu && { 'X-Kayit-Kodu': encodeURIComponent(kayitKodu) }),
        ...(yol.startsWith('/api/yonetim/') && { 'X-Yonetim': '1' }),
      },
    });
  } catch { return { tamam: false, durum: 0, veri: { mesaj: 'Sunucuya ulaşılamadı. İnternetini kontrol edip yeniden dene.' } }; }
  return { tamam: y.ok, durum: y.status, veri: await y.json().catch(() => ({ mesaj: 'Sunucudan beklenmeyen bir cevap geldi. Yeniden dene.' })) };
}
