((root) => {
  'use strict';
  const qualities = ['Низкое', 'Обычное', 'Хорошее', 'Лучшее'];
  const sides = { left: 'Левая', right: 'Правая' };
  // Арсенал, «Аугметика»: только явно указанные изменения характеристик.
  const statChanges = {
    30: [{ ЛВ: -10 }],
    48: [{ ЛВ: -10 }, {}, { ЛВ: -5 }, { ЛВ: -5 }],
    49: [{ ЛВ: -10, СЛ: -10 }],
    61: [{}, {}, { СЛ: 5 }, { СЛ: 10 }],
  };
  // Scope is part of each value. None of these alter a global characteristic.
  const scopedChanges = {
    13: ['Полёт (6); тесты ЛВ −10', 'Полёт (8); ОБ торса +2', 'Полёт (10); тесты полёта +10', 'Полёт (12); ОБ торса +4'],
    31: ['Тесты зрения −10', 'Тесты зрения +5', 'Тесты зрения +10', 'Тесты зрения +15'],
    32: [
      'Тесты Акробатики, Уклонения, НР и ВС на слух −10',
      'Тесты ВС +5',
      'Тесты ВС на слух +10',
      'Тесты НР, Акробатики, Уклонения и ВС на слух +10',
    ],
    33: ['Тесты обоняния −10; тесты Скрытности −10', 'Тесты ВС на обоняние +5', 'Тесты ВС на обоняние +10', 'Тесты ВС на обоняние +20'],
    37: [
      '',
      'Тесты Логики и учёных знаний +10',
      'Тесты Логики и учёных знаний +20',
      'СверхИН (+1); тесты Логики и учёных знаний +30',
    ],
    38: ['', 'При работе с носителями: Знания, Сбор информации, Логика +10', 'При работе с носителями: Знания, Сбор информации, Логика +20', 'При работе с носителями: Знания, Сбор информации, Логика +30'],
    41: [
      '',
      'Тесты Ремесла (Летописец) +10',
      'Тесты Ремесла (Летописец) +10',
      'Тесты Ремесла (Летописец) +20',
    ],
    64: ['Тесты обоняния +10', 'Тесты обоняния +15', 'Тесты обоняния +20', 'Тесты обоняния +30; СверхВС (обоняние) +1'],
    102: ['Тесты ЛВ −10', '', 'Тесты ЛВ +10', 'Тесты ЛВ +20'],
    107: [
      'Тесты ИН +10',
      'СверхИН (+1); тесты ИН +10',
      'СверхИН (+1); тесты ИН +10',
      'СверхИН (+2); тесты ИН +15',
    ],
  };
  // Арсенал, «Аугметика», строки по ключам, качества F:I. Эти строки дополняют
  // только досье: когда действует условие и какой параметр получает поправку.
  const dossierByQuality = {
    8: ['Тесты с этой бионической рукой −10', '',
      'Тесты с этой рукой +5, тесты СЛ с ней +10. Бонусы двух рук не суммируются.',
      'Тесты с этой рукой +10, тесты СЛ с ней +20. Бонусы двух рук не суммируются.'],
    9: [5, 10, 15, 20].map((bonus) => `Тесты со встроенным инструментом +${bonus}`),
    10: ['Тесты НС встроенным оружием −10', 'Тесты НС встроенным оружием +5',
      'Тесты НС и Логики при стрельбе встроенным оружием +10',
      'Тесты Логики при стрельбе встроенным оружием +20. Оружие оснащено омни-прицелом.'],
    11: ['', '', 'Тесты с рукой-портом +5', 'Тесты с рукой-портом +5'],
    13: ['', 'При зависании: тесты НС −10. При наборе высоты и зависании: Бдительность наблюдателей +15 в пределах 500 м. Стартовый двигатель: 20 пусков.', '', ''],
    14: ['', 'Скрытность −10. Уклонение возможно только на ходу.', '', 'Тихие колёса.'],
    15: ['', 'Скрытность −10. Уклонение возможно с места.', '', 'Тихие колёса.'],
    16: ['', 'Скрытность −20', 'Скрытность −10', 'Тихие гусеницы.'],
    17: ['', 'Скрытность −20', 'Скрытность −10', 'Тихий ход. Можно ходить по отвесным поверхностям.'],
    18: ['Поправка низкого качества к Уклонению −5', 'Уклонение +10', 'Тихий ход.', ''],
    19: ['Поправка низкого качества к Уклонению −5', 'Уклонение +10', '', ''],
    22: ['Скрытность −10, тесты с манипуляторами −15', '', 'Тесты с манипуляторами +5', 'Тесты с манипуляторами +10'],
    24: ['', '', '', 'Черта: Ограниченная регенерация (бВН)'],
    25: [
      'БМУ: 2 порта. Для внешнего устройства: СВ +0 для активации, тесты Управления, ТехЮз, НС и ВС −10.',
      'БМУ: 3 порта. При работе с устройством: тесты +5, без теста активации. Функции обычных кибер-очков.',
      'БМУ: 5 портов, 1 защищённый вокс-канал управления (−30). Тесты с устройствами +10.',
      'БМУ: 10 портов, 5 защищённых вокс-каналов. Тесты с устройствами +20.',
    ],
    26: ['Тесты ВН при тяжёлой физической нагрузке −15', '', 'Тесты ВН +10', 'Дальность спринта ×2'],
    27: [
      'Физические действия −10, тесты Скрытности −15.',
      'бВН торса +1. Тесты ВН против ядовитых газов и инфекции +30, Скрытность −5. Без воздуха: 10 минут.',
      'Без воздуха: вдвое дольше. Можно дышать под водой.',
      'Тесты ВН и СЛ для физических действий +10',
    ],
    28: ['Тесты ВН −10', 'Тесты ВН против ядов, токсинов и инфекции +20',
      'Тесты ВН против ядов, токсинов и инфекции +30, тесты снятия зависимости +10', ''],
    29: ['Тесты ВН −5', 'Тесты ВН против токсинов и зависимости +10', '', ''],
    30: ['Тесты ВН −10', 'Сопротивление токсинам из пищи +20', 'Голод и жажда наступают на 2 суток позже.',
      'Встроенное питание: 2 батареи лазгана.'],
    31: ['', 'Ретинальный дисплей.', 'Фотолинзы и защита от вспышек.',
      'Тепловое и фото-видение, функции магнокля лучшего качества.'],
    32: ['', '', '', 'Игнорирует штрафы микрогравитации.'],
    33: ['', '', '', 'Память запахов: до 5 + бИН для выслеживания источника.'],
    34: ['Физические действия −10, пока батарея греется при зарядке или разрядке.',
      'Ёмкость: 60 зарядов лазгана.', '', ''],
    35: ['', 'Слышимость голоса: до 3 км.', '', 'Имитация чужих голосов: тест ВС +0'],
    36: ['Тесты ВС через «Грозный глаз» −10', '', 'Тесты НС и ВС через «Грозный глаз» +10', ''],
    39: ['', '', 'Банки данных, ретинальный дисплей, защита от ЭМИ.',
      'Банки данных, ретинальный дисплей, защита от ЭМИ, малый ауспекс лучшего качества и сонар.'],
    42: [
      'Подкожный блок: 1 функция (фонарь, паспорт или хроно).',
      'Подкожный блок: 1 функция простого электронного устройства.',
      'Подкожный блок: функция простого устройства и ещё одна функция.',
      'Подкожный блок: 2 простые функции либо 1 сложная (моно-ауспекс или инфо-планшет) и 1 простая.',
    ],
    44: ['Социальные тесты с незнакомыми людьми −5', '', '', ''],
    45: ['', 'Инфузионные порты: руки и над ключицами.', 'Скрытые инфузионные порты: руки, ноги и над ключицами.', ''],
    46: ['', 'Тесты обнаружения внутренней полости −10', 'Тесты обнаружения внутренней полости −20',
      'Тесты обнаружения внутренней полости −20. Технику внутри можно подключить к БМУ или каналу данных.'],
    47: ['Тесты с устройством во внутреннем приборе −10', 'Тесты с устройством во внутреннем приборе +0', '', ''],
    49: ['', ...Array(3).fill('Черта естественного оружия: Смертельное естественное оружие.')],
    50: ['', 'При использовании Эндо-дендрита: Медика +20, Первая помощь +30. 3 инфузионных порта.',
      'Запас медикаментов: 5 доз.', 'Встроенный диагностр.'],
    51: ['Маглев-спирали: Парящее (½ бИН) до 6 ч.', 'Маглев-спирали: Парящее (бИН) до 12 ч.',
      'Время работы маглев-спиралей: до 24 ч.', 'Маглев-спирали: Парящее (2 × бИН) до 24 ч.'],
    54: ['При смене цвета волос: СВ +10', 'Тест смены цвета волос на ступень легче.',
      'При смене цвета волос: СВ +30. Сложность сложных оттенков определяет ведущий.',
      'Простой цвет волос меняется без теста. Сложный цвет: СВ +0. Смена причёски: базово СВ +0.'],
    55: ['Социальные тесты −5. При смене на простой цвет кожи: СВ −10',
      'При смене на простой цвет кожи: СВ +0', 'Тест смены цвета кожи +10',
      'Простой цвет кожи меняется без теста. Сложный или неестественный цвет: СВ +0 с поправкой ведущего.'],
    56: ['Банк: 1 лицо. При смене образа: СВ −10. Тесты разоблачения −20.',
      'Банк: 2 внесённых лица помимо исходного. При смене: СВ +0. Бдительность и Проницательность при разоблачении −30.',
      'Банк образов +1. При смене: СВ +10. Тесты разоблачения −40.',
      'Смена на внесённый образ без теста. При копировании нового лица: ВС +0 с поправкой ведущего.'],
    57: ['Тест имитации −10, разоблачения −20, тесты ВН −5',
      'Имитация слышимых человеком звуков: ВС +0. Разоблачение имитации человеческого голоса −30.',
      'Тест имитации +10, разоблачения −40',
      'Простые человеческие голоса: без теста. Имитация голоса ксеноса −10 с поправкой ведущего.'],
    60: ['Тесты с этой органической конечностью −5', '', '', 'Замена пары органических конечностей: тесты +10.'],
    61: ['Полёт (½ бСЛ). На земле Уклонение −20. Тесты полёта −10.',
      'Полёт (½ бСЛ). На земле Уклонение −10.',
      'Полёт (½ бСЛ). На земле Уклонение −5. Тесты полёта +5.',
      'Полёт (бСЛ). На земле Уклонение −5. Тесты полёта +10.'],
    62: ['Химическая железа: 1 программируемый препарат.', 'Химическая железа: 3 программируемых препарата.',
      'Химическая железа: 3 программируемых препарата, запас 1 доза.',
      'Химическая железа: 4 программируемых препарата, запас 2 дозы.'],
    63: [
      'Зрение: при плохом освещении штраф меньше на 10, при обычном −10, при ярком −20.',
      'Зрение: при плохом освещении без штрафа, при обычном −5, при ярком −10.',
      'Зрение: при плохом освещении +10, в полной темноте штраф меньше на 10, при обычном без штрафа, при ярком −5.',
      'Зрение: при плохом освещении +20, в полной темноте тепловое зрение, при обычном и ярком без штрафа.',
    ],
    64: ['Выслеживание запаха: ½ бВС × 5 м.', 'Выслеживание запаха: бВС × 5 м.',
      'Выслеживание запаха: бВС × 10 м.', 'Выслеживание запаха: бВС × 20 м. Штраф за яркие посторонние запахи вдвое меньше.'],
    66: ['', '', 'Тесты ВН против ядов и токсинов +5', 'Тесты сопротивления ядам и токсинам +10'],
    102: ['Уровень записываемого навыка: базовый.', 'Уровень записываемого навыка: продвинутый (+10).',
      'Уровень записываемого навыка: экспертный (+20).', 'Уровень записываемого навыка: экспертный (+30).'],
    103: ['Зарядка Катушки Потенци: ТехЮз −10. Ладонный фонарь.',
      'Зарядка Катушки Потенци: ТехЮз +5. Регулируемые ладонные фонари, хроно.',
      'Зарядка Катушки Потенци: ТехЮз +10. Фонари со вспышкой «Ослепительное (0)», хроно.',
      'Зарядка Катушки Потенци: ТехЮз +20'],
    104: [
      'Сопротивление газам +20. Воздух на 3 часа, вокс-модулятор не работает, скорость речи до ×25.',
      'Сопротивление газам +40, тесты вокс-модуляции +10. Воздух на 12 часов.',
      'Тесты вокс-модуляции +20. Неограниченный запас воздуха, инфразвуковой диапазон.',
      'Тесты ВН и СЛ для физических действий +10',
    ],
    105: ['2 порта дендритов', '4 порта дендритов. Тесты Управления +5.',
      '6 портов дендритов. Тесты Управления +10.', '8 портов дендритов'],
    106: ['Ёмкость катушки: 3 + ½ бВН зарядов. Без самозарядки.', 'Ёмкость катушки: 5 + ½ бВН зарядов.',
      'Ёмкость катушки: 5 + бВН зарядов.', 'Ёмкость катушки: 5 + 2 × бВН зарядов.'],
    107: ['', 'Встроенные функции БМУ хорошего качества: 5 портов, 1 защищённый вокс-канал, тесты с устройствами +10.',
      'Встроенные функции БМУ лучшего качества: 10 портов, 5 защищённых вокс-каналов, тесты с устройствами +20.', ''],
  };
  const dossierByImplant = {
    10: 'Допустимое отдельно полученное оружие: пистолет или основное массой до 5 кг.',
    11: 'Сменные насадки: рука-оружие, инструмент или кисть.',
    14: 'Сопротивление сдвигу и опрокидыванию +20.',
    15: 'Сопротивление сдвигу и опрокидыванию +20.',
    16: 'Черта: Ползающее. Сопротивление сдвигу и опрокидыванию +30.',
    17: 'Карабканье, Акробатика, Атлетика и сопротивление опрокидыванию +30. Игнорирует трудный ландшафт.',
    18: 'Парящий (СКР). В разреженной атмосфере СКР вдвое меньше, в вакууме движения нет.',
    19: 'Парящий (СКР), в микрогравитации — Полёт (СКР). Запас топлива: сутки работы.',
    20: 'Тесты сопротивления силовому смещению −20.',
    21: 'Тесты сопротивления силовому смещению −20.',
    22: 'Манипуляторы можно применять для подъёма и работы с предметами, кроме стрелкового оружия.',
    36: 'Ручная перезарядка не требуется.',
    46: 'Вместимость полости: один предмет размера −2 или несколько меньшего размера общей массой до 3 кг.',
    47: 'Устанавливаемые приборы: малый когитатор, инфо-планшет, малый ауспекс, картограф, мультикомпас или дозатор.',
    51: 'Маглев-спирали работают в среде металлических структур или естественного магнитного поля. Требуются Импланты Механикус.',
    65: 'Диапазоны слуха: инфра- и ультразвук.',
    69: 'Ардити: 2 слота запястного и 2 слота заплечного вооружения, солнечный конвертер.',
    72: 'Образ из банка: СВ +0, размер носителя или на 1 меньше. Разоблачение −40. У лучшего качества при копировании нового образа — ВС −10 и СВ −10.',
    73: 'Встроенное поле: Щит Омнисии. Для ослушания команды: тест СВ −50.',
    111: 'Оптика: ночное и тепловое зрение, микроскоп, магнокль, фара до «Ослепляющего (1)», телескопический прицел и дальномер-целеуказатель.',
    112: 'Крепление: пистолет с видеопередатчиком и ЛЦУ либо нож.',
    113: 'Крепление: основное оружие либо два пистолета (однотипные — «Спаренное», разнотипные — «Комби»). Видеопередатчик и ЛЦУ.',
    114: 'Крепление: тяжёлое оружие либо два основных (однотипные — «Спаренное», разнотипные — «Комби»). Видеопередатчик и ЛЦУ. Занимает 2 порта.',
    115: 'При работе дендритом: Медика, Первая помощь и Допрос (пытки) +10. 10 лекарственных слотов по 20 доз, 10 доз синт-крови, диагностр, скальпель, сшиватель и эндо-дендриты.',
    116: 'При тестах Силы этой серво-рукой: СЛ 50, СверхСЛ +5.',
    117: 'При работе дендритом: ТехЮз и Производство +10. При Производстве +1 степень успеха за каждую вторую. Комби-инструмент, лаз-резак, электро-кадило и распылитель на 10 доз.',
    118: 'Бдительность и Знания при исследовании объектов +10, тесты Химики +10, в том числе при торговле химвеществами. До 10 образцов размером до −3 включительно. Встроены ручной ауспекс и когитатор хорошего качества, хроно, микроскоп, фара, мультикомпас и картограф.',
    119: 'При тестах Силы этой серво-клешнёй: СЛ 75, СверхСЛ +5. Занимает 2 порта.',
    120: 'ОБ торса +6. Полёт 4/12. Занимает 4 порта. Встроены гравишют, прыжковый ранец, серво-рука, ремесленный дендрит, серво-манипулятор и плазменный резак.',
  };
  function enduranceContribution({ row, quality }) {
    const q = qualities.indexOf(quality);
    return (row === 26 && (q === 1 || q === 3)) ||
      ([27, 28, 29, 104].includes(row) && q === 3);
  }
  function enduranceForInstall(picks, stat) {
    const count = picks.filter((p) => p.installed && enduranceContribution(p)).length;
    // Ask for the installation value if several sources would change the same bonus.
    return count > 1 ? null : Math.floor(stat / 10) + count;
  }
  // A26:I29: count each distinct organ at its installed quality.
  function organEndurance(installed) {
    const sources = installed.filter((pick) => pick.row >= 26 && pick.row <= 29 &&
      (enduranceContribution(pick) || (pick.row === 27 && pick.quality === 'Обычное')));
    if (sources.length === 0) return {};
    if (sources.some((source) => installed.some((pick) => pick !== source && pick.row === source.row))) {
      return { anchor: sources[0], summary: 'Общий итог бВН от органов не рассчитан: установлен повтор одного органа.' };
    }
    const general = sources.filter(enduranceContribution).length;
    const torso = sources.length;
    return {
      anchor: sources[0],
      general,
      summary: `Поправки бВН от органов: общая ${signed(general)}, для торса ${signed(torso)}, для остальных зон ${signed(general)}.`,
    };
  }
  const sameSides = (picks) =>
    picks.length === 2 && picks.some((p) => p.side === 'left') && picks.some((p) => p.side === 'right');
  function limbTestEffects(pick, installed) {
    if (pick.quality !== qualities[0] || ![8, 12].includes(pick.row)) return [];
    const peers = installed.filter((other) => area(other.row) === area(pick.row));
    const pair = peers.length === 2 && sameSides(peers) &&
      peers.every((other) => other.row === pick.row && other.quality === pick.quality);
    if (pick.row === 8) return pair ? [] : ['Тесты ЛВ −5 от плохой бионической руки.'];
    const effects = pair && pick.side === 'right' ? [] :
      ['Плохая бионическая нога: поправка отдельного протеза к СКР −1. Бег недоступен.'];
    if (!pair) effects.push('Тесты Уклонения и ЛВ −5 от плохой бионической ноги.');
    else if (pick.side === 'left') effects.push('Пара плохих ног: Уклонение −10, штраф к тестам ЛВ снят.');
    return effects;
  }

  function dossierEffects(pick, installed, fixedProfile) {
    const quality = qualities.indexOf(pick.quality);
    const effects = [
      dossierByImplant[pick.row],
      dossierByQuality[pick.row]?.[quality],
      ...limbTestEffects(pick, installed),
    ];
    // B36 and F36:G36: manual reloading and the weapon trait are distinct.
    if (pick.row === 36 && (quality === 0 || quality === 1))
      effects.push('Черта «Перезарядка»: после выстрела требуется пауза в один раунд.');
    if (fixedProfile && pick.row === 70)
      effects.push('Тесты Атлетики, Акробатики, Уклонения и Парирования +10');
    return effects.filter(Boolean);
  }

  function area(row) {
    return [8, 9, 10, 11].includes(row) ? 'рука' : row === 12 ? 'нога' : null;
  }
  // «Общая механика» B79:C114: indexed by бСЛ + бВН. Preserve the source's precision.
  const loads = [[1.13,2.26],[2.25,4.5],[4.5,9],[9,18],[18,36],[27,54],[36,72],[45,90],[56,112],[67,134],[78,156],[90,180],[112,224],[225,450],[337,674],[450,900],[675,1350],[900,1800],[1350,2700],[1800,3600],[2250,4500],[3375,6750],[5062.5,10125],[7593.75,15187.5],[11390.625,22781.25],[17085.9375,34171.875],[25628.90625,51257.8125],[38443.359375,76886.71875],[57665.0390625,115330.078125],[86497.55859375,172995.1171875],[129746.337890625,259492.67578125],[194619.5068359375,389239.013671875],[291929.26025390625,583858.5205078125],[437893.8903808594,875787.7807617188],[656840.8355712891,1313681.6711425781],[985261.2533569336,1970522.5067138672]];
  // «Аугметика» B/F:I14–22, B105. Null means the column leaves the value ambiguous.
  const chassis = {
    14: { speed: { base: 2, byQuality: [-1, 0, 4, 0] }, load: [null, [4, 2], [5, 3], [4, 2]] },
    15: { speed: { base: 1, byQuality: [-2, 0, 4, 0] }, load: [null, [5, 4]] },
    16: { speed: { base: 0, byQuality: [-2, -1, 0, 0] }, load: [[8, 4], [8, 4], [8, 4], [8, 4]] },
    17: { speed: { base: 0, byQuality: [-1, 0, 0, 0] }, load: [[4, 4], [4, 4], [4, 4], [4, 4]] },
    18: { speed: { base: 4, byQuality: [-2, 0, 2, 3] }, load: [null, null, null, [2, 2]], medium: 'плотная атмосфера' },
    19: { speed: { base: 5, byQuality: [-2, 0, 2, 3] }, load: [null, null, null, [4, 4]] },
    20: { travel: ['Парящий (3)', 'Парящий (5)', 'Парящий (6)', 'Парящий (7)'] },
    21: { flightFromSpeed: [-3, 0, 1, 2] },
    22: { travel: ['Парящий (3)', 'Парящий (5)', 'Парящий (7)', 'Полёт (8)'] },
    105: { load: [[2, 2], [2, 2], [2, 2], [2, 2]] },
  };
  const chassisProtection = {
    15: ['ОБ торса и ходовой: 5', 'ОБ торса и ходовой: 5', 'ОБ торса и ходовой: 5',
      'Поправка ОБ торса и ходовой: +5. Итог требует уточнения.'],
    16: Array(4).fill('ОБ торса и ходовой: 5'),
    17: Array(4).fill('ОБ торса и ходовой: 5'),
    18: Array(4).fill('ОБ торса и ходовой: 5'),
    19: Array(4).fill('ОБ торса и ходовой: 5'),
    20: ['Поправка ОБ торса: +5', 'Поправка ОБ торса: +5', 'Поправка ОБ торса: +5', 'ОБ торса: 7'],
    21: ['Поправка ОБ торса: +5', 'Поправка ОБ торса: +5', 'Поправка ОБ торса: +5', 'ОБ торса: 7'],
  };
  // A69 and A71 use the confirmed «Машина» exception for strength only.
  const fixedBodies = { 69: 50, 70: 75, 71: 50, 73: 60 };
  const replacementRows = new Set([69, 70, 71, 72, 73, 74, 78, 79]);
  const competesWithBody = ({ row }) =>
    replacementRows.has(row) || (row >= 8 && row <= 22) || [48, 49, 61].includes(row);
  // F69/F71 (уточнение автора): стандартные бионические органы из строк 31–33.
  const builtInSenses = [[31, 'зрение'], [32, 'слух'], [33, 'обоняние']];
  const signed = (n) => n > 0 ? `+${n}` : String(n);
  function traitsFor(character) {
    return [...(character.race?.traits ?? []), ...(character.specialtyTraits ?? [])];
  }
  function superBonus(traits, stat) {
    const pattern = new RegExp(`Сверх\\s*${stat}\\s*\\(\\s*\\+?(\\d+)\\s*\\)`);
    return traits.reduce((total, trait) => total + Number(pattern.exec(trait)?.[1] ?? 0), 0);
  }
  function fleshMachineRating(installed, stats, character, organBonus) {
    if (organBonus.anchor && organBonus.general === undefined) return null;
    const hasRespiratoryBonus = installed.some((pick) => pick.row === 104 && enduranceContribution(pick));
    const endurance = hasRespiratoryBonus
      ? enduranceForInstall(installed, stats.ВН)
      : Math.floor(stats.ВН / 10) + (organBonus.general ?? 0);
    if (endurance === null) return null;
    // F71: use the current global бВН before the Machine trait can affect it.
    return Math.floor((endurance + superBonus(traitsFor(character), 'ВН')) / 2);
  }
  function chassisEffects(p, q, installed, stats, character, { dossier = false, machineBody, loadEndurance, unresolvedParts = [] } = {}) {
    const rule = chassis[p.row];
    if (!rule || q < 0) return [];
    const traits = traitsFor(character);
    const others = [...installed, ...unresolvedParts].filter((other) => other !== p && other !== machineBody);
    const travelConflict = others.some((other) =>
      (other.row >= 12 && other.row <= 22) || replacementRows.has(other.row),
    );
    const effects = [];
    const size = traits.map((trait) => /Размер\s*\(\s*([+−-]?\d+)\s*\)/.exec(trait)).find(Boolean);
    const sizeBonus = machineBody?.row === 69 ? 1 : Number(size?.[1].replace('−', '-') ?? 0);
    const agility = Math.floor(stats.ЛВ / 10) + superBonus(traits, 'ЛВ') +
      sizeBonus;
    const hasOtherTravel = traits.some((trait) => /^(Летун|Пол[её]т|Парящ|Копатель)/i.test(trait));
    const speed = rule.speed ? rule.speed.base + rule.speed.byQuality[q] : 0;
    const flight = rule.flightFromSpeed?.[q];
    const groundSpeed = agility > 0 ? agility : 0.5;
    const travel = flight == null
      ? rule.travel?.[q]
      : `Летун (${flight < 0 ? Math.max(1, groundSpeed + flight) : groundSpeed + flight})`;
    if ((speed !== 0 || travel) && (travelConflict || hasOtherTravel))
      effects.push('СКР шасси: совместное действие с другой заменой или способом движения требует решения.');
    else if (speed !== 0) {
      const after = groundSpeed + speed > 0 ? groundSpeed + speed : 0.5;
      effects.push(`СКР: ${groundSpeed} → ${after} м (${signed(speed)} от шасси${rule.medium ? `; ${rule.medium}` : ''})`);
    } else if (travel) effects.push(`Способ движения: ${travel}`);

    // H15/I15: use the confirmed values in the dossier while export keeps its current rules.
    const confirmedIlon = dossier && p.row === 15;
    const protection = chassisProtection[p.row]?.[confirmedIlon && q === 3 ? 1 : q];
    if (machineBody && p.row >= 14 && p.row <= 19) {
      effects.push('ОБ ходовой: 5');
    } else if (machineBody && (p.row === 20 || p.row === 21)) {
      effects.push('Перенос попаданий с ходовой на торс при этом сочетании требует решения.');
    } else if (protection) {
      effects.push(travelConflict
        ? 'ОБ шасси: совместное действие с другой заменой требует решения.'
        : protection);
    }
    if (p.row === 22 && !travelConflict) effects.push('При движении на всех ногах: Многоногое (4).');
    if (p.row === 17 && !travelConflict) effects.push('Базовая ходовая: Многоногое (4).');

    const load = confirmedIlon && q === 2 ? [7, 6] : rule.load?.[q];
    if (load) {
      const otherLoadSource = others.some((other) => chassis[other.row]?.load ||
        replacementRows.has(other.row) || [12, 48, 49].includes(other.row));
      if (otherLoadSource) effects.push('Ношение и подъём: сложение с другим имплантом требует решения.');
      else {
        const endurance = loadEndurance ?? enduranceForInstall(installed, stats.ВН);
        const index = Math.floor(stats.СЛ / 10) + superBonus(traits, 'СЛ') +
          superBonus(traits, 'ВН') + endurance;
        const carry = endurance === null ? null : loads[index + load[0]]?.[0];
        const lift = endurance === null ? null : loads[index + load[1]]?.[1];
        if (carry != null) effects.push(`Ношение: ${carry} кг (бВН ${signed(load[0])} для расчёта)`);
        if (lift != null) effects.push(`Подъём: ${lift} кг (бВН ${signed(load[1])} для расчёта)`);
        if (carry == null || lift == null) effects.push('Для части расчёта нагрузки нет однозначной строки таблицы.');
      }
    }
    return effects;
  }
  function uniqueImplantKey(pick) {
    // Keep the existing limb pairing rules, and allow independently mounted dendrites.
    if ((pick.row >= 8 && pick.row <= 12) ||
      [50, 111, 112, 113, 115, 116, 117, 118, 119].includes(pick.row)) return null;
    return pick.id ?? pick.row;
  }

  function installationBlocked(pick, picks) {
    const key = uniqueImplantKey(pick);
    return key !== null && picks.some((other) =>
      other !== pick && other.installed && uniqueImplantKey(other) === key);
  }

  function legSideOccupied(pick, picks, side = pick.side) {
    return pick.row === 12 && !!side && picks.some((other) =>
      other !== pick && other.row === 12 && other.installed && other.side === side);
  }

  // Promote only explicitly granted character traits from the already calculated dossier effects.
  const traitPatterns = {
    13: /^Полёт \(\d+\)$/,
    16: /^Ползающее$/,
    17: /^Многоногое \(4\)$/,
    24: /^Ограниченная регенерация \(бВН\)$/,
    37: /^СверхИН \(\+\d+\)$/,
    39: /^СверхИН \(\+\d+\)$/,
    48: /^СверхСЛ \(\+\d+\)$/,
    49: /^СверхСЛ \(\+\d+\)$/,
    64: /^СверхВС \(обоняние\) \+1$/,
    69: /^(?:Размер|Машина) \(\d+\)$/,
    70: /^(?:Сверх(?:СЛ|ВН) \(\+\d+\)|Автостабилизация)$/,
    71: /^Машина \(\d+\)$/,
    73: /^(?:Сверх(?:СЛ|ВН) \(\+\d+\)|Автостабилизация)$/,
    107: /^СверхИН \(\+\d+\)$/,
  };

  function dossierTraits(dossierRows) {
    const traits = new Map();
    for (const [pick, lines] of dossierRows) {
      const pattern = traitPatterns[pick.row];
      if (!pattern || (pick.row === 16 &&
        lines.some((line) => line.startsWith('ОБ шасси: совместное действие')))) continue;
      for (const line of lines) {
        for (const effect of line.split(/[;.](?: |$)/)) {
          const trait = effect.replace(/^(?:Черта|Базовая ходовая): /, '');
          if (!pattern.test(trait)) continue;
          if (!traits.has(trait)) traits.set(trait, new Set());
          traits.get(trait).add(`${pick.name ?? `Аугметика, строка ${pick.row}`} (${pick.quality.toLowerCase()} качество)`);
        }
      }
    }
    return traits;
  }

  function calculateInstalled(installed, baseStats, character, unresolvedParts = []) {
    const organBonus = organEndurance(installed);
    // G20 and the author's clarification: exactly one module replaces the machine's running gear.
    const competingParts = [...installed, ...unresolvedParts].filter(competesWithBody);
    const machineBody = competingParts.find((pick) => pick.row === 69 || pick.row === 71);
    const machineChassis = competingParts.length === 2 && machineBody && unresolvedParts.length === 0
      ? competingParts.find((pick) => pick.row >= 14 && pick.row <= 22 && qualities.includes(pick.quality))
      : undefined;
    const rows = new Map();
    const fixedProfiles = new Set();
    const sensoryBodies = new Set();
    const dataChannels = new Map();
    const dossierOverrides = new Map();
    const changes = {};
    const talents = new Set();
    const repeatedStats = new Set();
    for (const p of installed) {
      const effects = [];
      const q = qualities.indexOf(p.quality);
      const count = installed.filter((item) => item.row === p.row).length;
      const bonuses = statChanges[p.row]?.[q];
      if (bonuses) {
        if (count > 1) {
          for (const stat of Object.keys(bonuses)) repeatedStats.add(stat);
          if (Object.keys(bonuses).length) effects.push('Для повторов одного импланта сложение не определено.');
        } else {
          for (const [stat, delta] of Object.entries(bonuses)) {
            changes[stat] = (changes[stat] ?? 0) + delta;
            effects.push(`${stat} ${delta > 0 ? '+' : ''}${delta}`);
          }
        }
      }
      if ((p.row === 37 && q === 1) || (p.row === 41 && q >= 1)) talents.add('Идеальная память');
      if (p.row === 49 && q >= 1)
        for (const talent of ['Бугрящиеся бицепсы', 'Стальная челюсть', 'Стена']) talents.add(talent);
      if (enduranceContribution(p)) effects.push('Вклад в бВН: +1');
      const scoped = scopedChanges[p.row]?.[q];
      if (scoped) effects.push(scoped);
      if (p.row === 38 && scoped) dataChannels.set(p, scoped);
      if (p.row === 48 && q >= 0) effects.push(`СверхСЛ (+${q + 1})`);
      if (p.row === 39 && q >= 2) effects.push('СверхИН (+2); знания, Логика и ТехЮз +20');
      // F:I39 and F:I41: each built-in channel has one effective quality.
      if ((p.row === 39 || p.row === 41) && q >= 2) {
        const channelQuality = p.row === 39 ? 3 : q;
        const channelEffect = scopedChanges[38][channelQuality];
        dataChannels.set(p, channelEffect);
        effects.push(channelEffect);
      }
      if (p.row === 43 && q >= 0) {
        // F43:I43: the author confirmed that the +2 base survives at every quality.
        effects.push(`ОБ подкожной брони: голова ${q === 3 ? '+1' : '0'}, торс +2, руки +2, ноги +2`);
        if (q === 0) effects.push('Тесты ЛВ −10');
        if (q === 2) effects.push('ОБ защищает от огня и холода.');
        if (q === 3) effects.push('Останавливает кровотечение от ранений конечностей.');
      }
      if (p.row === 44 && (q === 0 || q === 1)) effects.push('ОБ головы +1');
      if (p.row === 49 && q === 1) effects.push('ОБ головы и торса +1');
      if (p.row === 49 && q >= 2) effects.push(`СверхСЛ (+${q - 1})`);
      const zone = area(p.row);
      if (zone && q >= 0) {
        const peers = installed.filter((other) => area(other.row) === zone);
        if (!p.side) effects.push('Сторона не указана.');
        else if (peers.some((other) => other !== p && other.side === p.side))
          effects.push('На эту сторону уже указан другой протез. Локальный ОБ не рассчитан.');
        else if (Number.isInteger(p.enduranceAtInstall)) {
          const extra = [8, 12].includes(p.row) ? (q === 1 ? 1 : q === 3 ? 2 : 0) : 0;
          effects.push(`${sides[p.side]} ${zone}: ОБ протеза ${p.enduranceAtInstall + extra} (бВН при установке ${p.enduranceAtInstall}${extra ? ` + ${extra} за качество` : ''})`);
        } else effects.push('Для расчёта ОБ подтвердите бВН при установке.');
        const pair = peers.filter((item) => item.row === p.row && item.quality === p.quality);
        if (p.row === 12 && q >= 2 && sameSides(pair) && peers.length === 2 && p.side === 'left') {
          effects.push(`Пара ног: СКР +${q - 1}; Атлетика, Уклонение и Акробатика +${(q - 1) * 5}`);
        }
        if (p.row === 8 && q === 0 && peers.length === 2 && sameSides(pair) && p.side === 'left')
          effects.push('Пара рук: штраф −5 к тестам ЛВ снимается.');
        if (p.row === 9 && q === 0) {
          if (peers.length === 2 && sameSides(pair)) {
            if (p.side === 'left') effects.push('Пара моно-задачных рук: штраф −5 к тестам ЛВ снят.');
          } else {
            effects.push('Тесты ЛВ: штраф −5 от моно-задачной руки.');
          }
        }
      }
      rows.set(p, effects);
    }
    for (const stat of repeatedStats) delete changes[stat];
    const stats = { ...baseStats };
    for (const [stat, delta] of Object.entries(changes)) stats[stat] += delta;
    // The existing load lookup uses global бВН. The torso and unconfirmed sources stay separate.
    const loadEndurance = organBonus.general > 1 &&
      !installed.some((pick) => pick.row === 104 && enduranceContribution(pick))
      ? Math.floor(stats.ВН / 10) + organBonus.general
      : undefined;
    for (const p of installed) {
      const effects = rows.get(p);
      const quality = qualities.indexOf(p.quality);
      if (p === machineChassis) dossierOverrides.set(p, [...effects]);
      else if ((p.row === 15 && quality >= 2) || (loadEndurance !== undefined && Object.hasOwn(chassis, p.row)))
        dossierOverrides.set(p, [...effects, ...chassisEffects(p, quality, installed, stats, character, { dossier: true, loadEndurance, unresolvedParts })]);
      effects.push(...chassisEffects(p, quality, installed, stats, character, { unresolvedParts }));
      if (!Object.hasOwn(fixedBodies, p.row)) continue;
      const strength = fixedBodies[p.row];
      const traits = traitsFor(character);
      let bodyEffects = effects;
      if (competingParts.length > 1) {
        if (machineChassis && p === machineBody) {
          bodyEffects = [...effects];
          dossierOverrides.set(p, bodyEffects);
        }
        effects.push('Совместимость замен тела требует решения. Итоговый профиль комплекса не рассчитан.');
        if (bodyEffects === effects) continue;
      }
      if (p.row === 69 || p.row === 71) sensoryBodies.add(p);
      if (p.row === 69) bodyEffects.push('Корпус: ОБ 12 (Флак, Керамит); Размер (1); Машина (8).');
      if (character.race?.id !== 'human' || superBonus(traits, 'СЛ')) {
        bodyEffects.push(`СЛ ${strength} по Арсеналу; применение к этому профилю требует решения.`);
        continue;
      }
      if (p.row === 73) bodyEffects.push('ОБ лат: 6 на всех зонах.');
      fixedProfiles.add(p);
      changes.СЛ = strength - baseStats.СЛ;
      stats.СЛ = strength;
      bodyEffects.push(`СЛ: ${baseStats.СЛ} → ${strength}`);
      if (p.row === 70 || p.row === 73) {
        talents.add('Бугрящиеся бицепсы');
        bodyEffects.push(`СверхСЛ (+${p.row === 73 ? 2 : 5}); СверхВН (+2); СКР +2; Автостабилизация`);
      }
    }
    if (machineChassis) {
      dossierOverrides.get(machineChassis).push(...chassisEffects(
        machineChassis, qualities.indexOf(machineChassis.quality), installed, stats, character,
        { dossier: true, machineBody, loadEndurance },
      ));
    }
    const channelSources = [...dataChannels.keys()];
    const hasChannelAlternatives = channelSources.some((pick) => pick.row === 38) &&
      channelSources.some((pick) => pick.row !== 38);
    const bestQuality = qualities.indexOf('Лучшее');
    const bestInstalledRows = new Set(installed
      .filter((pick) => pick.quality === qualities[bestQuality]).map((pick) => pick.row));
    const dossierRows = new Map([...rows].map(([pick, effects]) => {
      const channelEffect = dataChannels.get(pick);
      const details = [
        ...(dossierOverrides.get(pick) ?? effects),
        ...dossierEffects(pick, installed, fixedProfiles.has(pick)),
      ];
      if (pick === organBonus.anchor) details.push(organBonus.summary);
      if (sensoryBodies.has(pick)) {
        if (pick.row === 71) {
          const rating = fleshMachineRating(installed, stats, character, organBonus);
          details.push(rating === null
            ? 'Рейтинг «Машины» не рассчитан: общий бВН требует уточнения.'
            : `Черта: Машина (${rating})`);
        }
        for (const [row, sense] of builtInSenses) {
          if (bestInstalledRows.has(row)) continue;
          details.push(`Встроенный орган чувств: ${sense} (лучшее качество) — ${scopedChanges[row][bestQuality]}. ${dossierByQuality[row][bestQuality]}`);
        }
      }
      if (hasChannelAlternatives && channelEffect) {
        const channelName = pick.row === 38 ? 'Отдельный канал данных' : 'Встроенный канал данных';
        details[details.indexOf(channelEffect)] = `${channelName} — ${channelEffect}`;
        if (pick === channelSources[0])
          details.push('В одном тесте работы с носителем действует только бонус использованного канала. Бонусы каналов не складываются. Максимальный бонус не выбирается автоматически.');
      }
      return [pick, details];
    }));
    return { stats, changes, talents: [...talents], rows, dossierRows };
  }

  function calculate(picks, baseStats, character = {}) {
    const installed = picks.filter((pick) => pick.installed);
    const conflicts = installed.filter((pick) => installationBlocked(pick, installed));
    const active = installed.filter((pick) => !conflicts.includes(pick));
    const result = calculateInstalled(active, baseStats, character, conflicts.filter(competesWithBody));
    if (conflicts.length) {
      // Preserve the old export path and old saves; withhold both competing effects in the dossier.
      result.rows = calculateInstalled(installed, baseStats, character).rows;
      for (const pick of conflicts) result.dossierRows.set(pick, [
        'Установлено несколько имплантов этого вида. Снимите лишние, чтобы применить эффекты.',
      ]);
    }
    return { ...result, traits: dossierTraits(result.dossierRows) };
  }
  const api = { calculate, area, sides, enduranceForInstall, installationBlocked, legSideOccupied };
  if (typeof module !== 'undefined') module.exports = api;
  if (root) root.KadatAugmetics = api;
})(typeof window !== 'undefined' ? window : null);
