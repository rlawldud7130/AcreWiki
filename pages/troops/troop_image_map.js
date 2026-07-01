const FILE_ALIASES = {
  "검과.PNG": "장과.PNG",
  "먹도.PNG": "맥도.PNG",
  "쌍장.PNG": "쌍창.PNG",
  "우방.PNG": "무방.PNG",
  "방패.PNG": "망방.PNG",
  "궁수.PNG": "독궁.PNG",
  "농군.PNG": "냥꾼.PNG",
  "장쇠.PNG": "강쇠.PNG",
  "경기.PNG": "검기.PNG",
  "대포.PNG": "중기.PNG",
  "중기병.PNG": "중기.PNG",
};

const TITLE_ALIASES = {
  "검과": "장과",
  "먹도": "맥도",
  "쌍장": "쌍창",
  "우방": "무방",
  "방패": "망방",
  "궁수": "독궁",
  "농군": "냥꾼",
  "장쇠": "강쇠",
  "경기": "검기",
  "대포": "중기병",
  "중기": "중기병",
};

export function normalizeTroopImageFile(value) {
  const file = (value || "").toString().trim();
  return FILE_ALIASES[file] || file;
}

export function normalizeTroopTitle(value) {
  const title = (value || "").toString().trim();
  return TITLE_ALIASES[title] || title;
}
