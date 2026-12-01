/* 指导书第 6 项。地点来自题干，时段与分组是站内设计的行程。 */
(() => {
  const textPath = "data/beijing-case.txt";

  const places = [
    {
      id: "badaling",
      name: "八达岭长城",
      district: "延庆区",
      aliases: ["八达岭长城", "八达岭"],
      queries: ["八达岭长城景区", "八达岭长城"],
    },
    {
      id: "palace",
      name: "故宫博物院",
      district: "东城区",
      aliases: ["故宫博物院", "故宫", "紫禁城"],
      queries: ["故宫博物院午门", "故宫博物院"],
    },
    {
      id: "summer",
      name: "颐和园",
      district: "海淀区",
      aliases: ["颐和园"],
      queries: ["颐和园东宫门", "颐和园"],
    },
    {
      id: "temple",
      name: "天坛公园",
      district: "东城区",
      aliases: ["天坛公园", "天坛"],
      queries: ["天坛公园", "天坛"],
    },
    {
      id: "olympic",
      name: "奥林匹克公园",
      district: "朝阳区",
      aliases: ["北京奥林匹克公园", "奥林匹克公园", "奥林匹克森林公园"],
      queries: ["奥林匹克公园", "国家体育场鸟巢", "北京市朝阳区奥林匹克公园"],
    },
    {
      id: "tombs",
      name: "明十三陵",
      district: "昌平区",
      aliases: ["明十三陵", "十三陵", "定陵"],
      queries: ["明十三陵定陵", "定陵"],
    },
    {
      id: "universal",
      name: "北京环球度假区",
      district: "通州区",
      aliases: ["北京环球度假区", "北京环球影城", "环球影城", "环球度假区"],
      queries: ["北京环球度假区", "北京环球影城"],
    },
    {
      id: "lake",
      name: "雁栖湖",
      district: "怀柔区",
      aliases: ["雁栖湖景区", "雁栖湖"],
      queries: ["北京雁栖湖景区", "雁栖湖"],
    },
    {
      id: "tanzhe",
      name: "潭柘寺",
      district: "门头沟区",
      aliases: ["潭柘寺"],
      queries: ["潭柘寺", "潭柘寺景区"],
    },
  ];
  const byId = new Map(places.map((place) => [place.id, place]));
  const lodging = {
    id: "lodging",
    name: "北京东方花园饭店",
    address: "北京市东城区东直门南大街 6 号",
    district: "东城区",
    queries: ["北京东方花园饭店", "东城区东直门南大街6号"],
    source: "https://s.visitbeijing.com.cn/hotel/40101003",
  };
  const schedule = [
    {
      id: 1,
      title: "皇城中轴",
      weekday: "周二",
      color: "#b34a36",
      departure: "07:50",
      back: "18:30",
      stops: [
        ["palace", "08:30–12:30", "午门入院，沿中轴参观，从神武门或东华门离场"],
        ["temple", "14:00–17:15", "午饭后前往天坛，预留时间参观祈年殿一带"],
      ],
      note: "故宫安排在周二上午，按预约时段入场",
      source: ["故宫参观指南", "https://www.dpm.org.cn/Visit.html"],
    },
    {
      id: 2,
      title: "皇家园林与奥运",
      weekday: "周三",
      color: "#16766b",
      departure: "08:00",
      back: "19:00",
      stops: [
        ["summer", "09:00–12:45", "东宫门附近进园，游长廊与昆明湖东岸"],
        ["olympic", "14:45–17:45", "在奥林匹克公园看鸟巢和水立方外景"],
      ],
      note: "园林和奥运场馆安排在北城一线，午后留出跨区车程",
    },
    {
      id: 3,
      title: "长城与明陵",
      weekday: "周四",
      color: "#8c521c",
      departure: "07:00",
      back: "18:50",
      stops: [
        ["badaling", "09:00–12:15", "早到八达岭，预留步行、接驳与登城时间"],
        ["tombs", "14:10–16:30", "在返城途中游览明十三陵定陵景区"],
      ],
      note: "八达岭与明十三陵同日安排，减少重复往返西北郊",
    },
    {
      id: 4,
      title: "环球度假区",
      weekday: "周五",
      color: "#66539e",
      departure: "08:15",
      back: "20:45",
      stops: [
        [
          "universal",
          "09:30–19:30",
          "预留一整天，先到安检区，入园后按当日演出排期游玩",
        ],
      ],
      note: "09:30 为预计到达时段，入园时间查看当日官方日历",
      source: [
        "环球度假区运营日历",
        "https://www.universalbeijingresort.com/zh_CN/park-schedule",
      ],
    },
    {
      id: 5,
      title: "雁栖湖畔",
      weekday: "周六",
      color: "#1674a0",
      departure: "07:50",
      back: "17:55",
      stops: [
        ["lake", "09:30–15:45", "安排湖畔步行、午饭与休息，避开正午长时间暴晒"],
      ],
      note: "怀柔单日往返，预留周末进出城时间",
    },
    {
      id: 6,
      title: "门头沟古寺",
      weekday: "周日",
      color: "#8d546d",
      departure: "08:00",
      back: "15:30",
      stops: [["tanzhe", "09:30–13:15", "上午游潭柘寺，中午在景区周边用餐"]],
      note: "退房后寄存行李，返回东直门取行李，再安排返程",
    },
  ];

  function identify(input) {
    const source = String(input).normalize("NFKC");
    const matches = [];
    for (const place of places) {
      const match = place.aliases
        .map((alias) => ({ alias, start: source.indexOf(alias) }))
        .filter((item) => item.start >= 0)
        .sort(
          (a, b) => a.start - b.start || b.alias.length - a.alias.length,
        )[0];
      if (match) matches.push({ place, ...match });
    }
    return matches.sort((a, b) => a.start - b.start);
  }

  function daysFor(matches) {
    const ids = new Set(matches.map(({ place }) => place.id));
    return schedule.flatMap((day) => {
      const stops = day.stops
        .filter(([id]) => ids.has(id))
        .map(([id, time, description]) => ({
          place: byId.get(id),
          time,
          description,
        }));
      return stops.length ? [{ ...day, stops }] : [];
    });
  }

  window.RoamBeijingItinerary = { textPath, lodging, identify, daysFor };
})();
