/** 📤 Links para compartir una página (WhatsApp, Facebook, Telegram, mail) */
export interface LinksCompartir {
  url: string;
  texto: string;
  whatsapp: string;
  facebook: string;
  telegram: string;
  mail: string;
}

export function linksCompartir(url: string, texto: string): LinksCompartir {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(texto);
  return {
    url,
    texto,
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${texto} ${url}`)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${u}`,
    telegram: `https://t.me/share/url?url=${u}&text=${t}`,
    mail: `mailto:?subject=${t}&body=${encodeURIComponent(`${texto}\n\n${url}`)}`
  };
}
