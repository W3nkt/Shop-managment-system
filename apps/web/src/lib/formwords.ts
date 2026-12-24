// The browser writes "Please fill out this field" in its own language, which on many
// devices is English. With the app in Lao, these words take its place.
const marked = new Set<HTMLInputElement>();
const clear = () => { marked.forEach((el) => el.setCustomValidity('')); marked.clear(); };

export function laoFormWords() {
  document.addEventListener('invalid', (e) => {
    const el = e.target as HTMLInputElement;
    if ((localStorage.getItem('lang') || 'lo') !== 'lo' || el.validity.customError) return;
    el.setCustomValidity(el.validity.valueMissing ? 'ກະລຸນາໃສ່ຂໍ້ມູນຊ່ອງນີ້'
      : el.type === 'email' ? 'ອີເມວບໍ່ຖືກຕ້ອງ' : el.type === 'url' ? 'ລິ້ງບໍ່ຖືກຕ້ອງ' : 'ຂໍ້ມູນຊ່ອງນີ້ບໍ່ຖືກຕ້ອງ');
    marked.add(el);
  }, true);
  // Gone before the next try, or the form could never be sent.
  for (const type of ['input', 'click', 'keydown'] as const) document.addEventListener(type, clear, true);
}
