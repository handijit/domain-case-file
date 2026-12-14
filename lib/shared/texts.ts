// The module's Turkish words, in one place: the core flow's states and buttons, the own fields'
// names, the refusals (one sentence each, keyed by the refusal's reason), the field messages and
// the blockers. A program replaces any of them through the `texts` option; `{name}` marks a value
// filled in.

const CASE_FILE_TEXTS = {
  states: {
    open: "Açık",
    on_hold: "Beklemede",
    done: "Tamamlandı",
    cancelled: "İptal",
  },
  transitions: {
    hold: "Beklet",
    resume: "Devam et",
    complete: "Tamamla",
    convert: "Kayda bağla",
    cancel: "İptal et",
    reopen: "Yeniden aç",
  },
  flow: {
    label: "Dosya",
  },
  fields: {
    reference: "Dosya numarası",
    party: "Kişi",
    owner: "Sorumlu",
    plannedDate: "Planlanan tarih",
    revisitDate: "Yeniden ele alma tarihi",
    note: "Not",
  },
  permissions: {
    reopen: "Kapanmış dosyayı yeniden açma",
    group: "Dosya",
  },
  blockers: {
    field: "“{field}” alanı boş. Doldurup yeniden deneyin.",
    attachment: "“{category}” türünde ek yok. Eki ekleyip yeniden deneyin.",
    state:
      "Dosya {state} durumunda; bu adım yalnız açık ya da beklemedeki dosyada yapılır.",
  },
  errors: {
    invalid: "Girilen bilgilerde düzeltilmesi gereken yerler var.",
    notFound: "Dosya bulunamadı. Silinmiş olabilir.",
    typeNotFound: "“{code}” dosya türü bulunamadı.",
    unknownStage: "“{stage}” aşaması bu dosya türünde yok.",
    typeInUse:
      "Bu türde {count} dosya var; tür kaldırılamaz. Önce dosyaları başka yere alın.",
    blocked: "Dosya bu aşamaya geçemez: {reasons}",
    reasonRequired: "Bu adım için bir neden yazın.",
    alreadyConverted: "Dosya zaten bir kayda bağlandı.",
    notConvertible: "Bu dosya şu an kayda bağlanamaz: {reasons}",
    tasksUnavailable: "Görevler için hatırlatma paketi bağlı değil.",
    attachmentsUnavailable: "Ekler için belge paketi bağlı değil.",
    noActor: "Bu işlem için oturum açmış bir kullanıcı gerekir.",
  },
  invalid: {
    required: "Bu alan zorunlu.",
    tooLong: "En çok {max} karakter olabilir.",
    code: "Kod küçük harf, rakam, “_”, “.” ya da “-” olabilir; en çok 64 karakter.",
    stageKey:
      "Aşama kodu küçük harfle başlar; küçük harf, rakam ve “_” olabilir.",
    duplicateStage: "Bu aşama kodu türde iki kez geçiyor.",
    noOpenStage: "Türün en az bir açık aşaması olmalı.",
    state: "Durum açık, beklemede, tamamlandı ya da iptal olabilir.",
    tone: "Renk tanımlı tonlardan biri olmalı.",
    days: "0 ile {max} arasında tam gün sayısı olmalı.",
    alertAfterWait: "Uyarı günü bekleme gününden büyük olmalı.",
    field: "“{field}” bu dosyanın alanlarından biri değil.",
    noTasks: "Aşama görevi için hatırlatma paketi bağlı değil.",
    noAttachments: "Ek koşulu için belge paketi bağlı değil.",
    recordType:
      "Kayıt türü <paket>.<varlık> biçiminde olmalı (ör. party.account).",
    id: "Geçerli bir kayıt kimliği değil.",
    date: "Tarih YYYY-AA-GG biçiminde gerçek bir gün olmalı.",
    typeChange: "Dosyanın türü değiştirilemez.",
    unknownField: "Bilinmeyen alan.",
    boolean: "Evet ya da hayır olmalı.",
    number: "Tam sayı olmalı.",
    assignee: "Sorumlu “owner”, “none” ya da bir kullanıcı olmalı.",
    user: "Sorumlu bir kullanıcı kimliği olmalı (en çok 128 karakter).",
    status: "Durum açık, yapıldı, iptal ya da hepsi olabilir.",
  },
};

/** The sentences, group by group. */
type CaseFileTexts = {
  readonly [Group in keyof typeof CASE_FILE_TEXTS]: {
    readonly [Key in keyof (typeof CASE_FILE_TEXTS)[Group]]: string;
  };
};

/** A program's replacements: any group, any sentence. */
type CaseFileTextOverrides = {
  readonly [Group in keyof CaseFileTexts]?: Partial<CaseFileTexts[Group]>;
};

/** The module's words with a program's replacements over them, group by group. */
const mergeCaseFileTexts = (
  overrides: CaseFileTextOverrides = {}
): CaseFileTexts => {
  const merged: Record<string, Record<string, string>> = {};
  for (const [group, words] of Object.entries(CASE_FILE_TEXTS)) {
    const own = (overrides as Record<string, unknown> | null)?.[group];
    merged[group] = {
      ...words,
      ...(typeof own === "object" && own !== null
        ? (own as Record<string, string>)
        : {}),
    };
  }
  return merged as CaseFileTexts;
};

/** A sentence with its `{name}` marks filled in; a mark without a value stays as it is. */
const fillText = (
  template: string,
  values: Readonly<Record<string, string | number>> = {}
): string =>
  template.replace(/\{(\w+)\}/g, (mark, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : mark
  );

export { CASE_FILE_TEXTS, fillText, mergeCaseFileTexts };
export type { CaseFileTextOverrides, CaseFileTexts };
