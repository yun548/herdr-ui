/** Des pages au format réel de l'API Notion (2022-06-28), pour les tests. */

export const ST = {
  sandbox: "⏳ 1 - Sandbox",
  info: "➕ 1c - Need More Information",
  ack: "🙏🏻 1b - Acknowledged - Not Prioritized",
  progress: "👨‍💻 2 - In Progress",
  done: "✅ 3 - Done",
  rejected: "🙅🏻‍♂️ 4 - Rejected",
};
export const PR = {
  critique: "1 🔴 Critique",
  important: "2 🟠 Important",
  medium: "3 🟡 Medium",
  low: "4 🔵 Low",
  triage: "🔀 Triage",
  nonprio: "Non Priorisé",
};

const rt = (s) => ({ type: "rich_text", rich_text: s ? [{ type: "text", text: { content: s }, plain_text: s, href: null }] : [] });

export const personne = (nom, email) => ({
  object: "user",
  id: `u-${nom}`,
  name: nom,
  type: "person",
  person: email === undefined ? {} : { email },
});

/** Une page de la base, avec les vraies propriétés. */
export function page({ id, titre = `Demande ${id}`, statut, prio = "nonprio", type = "Other", assignes = [], demandeur = "Camille Durand - camille@exemple.com", description = "", urgent = false, slack = "", prise = null, resolution = null, cree = "2026-12-01T09:00:00.000Z" }) {
  return {
    object: "page",
    id: `page-${id}`,
    created_time: cree,
    url: `https://www.notion.so/Demande-${id}`,
    properties: {
      Title: { id: "title", type: "title", title: [{ type: "text", text: { content: titre }, plain_text: titre, href: null }] },
      ID: { id: "a", type: "unique_id", unique_id: { prefix: null, number: id } },
      Status: { id: "b", type: "status", status: { id: "s", name: ST[statut], color: "default" } },
      Priority: { id: "c", type: "select", select: { id: "p", name: PR[prio], color: "red" } },
      Type: { id: "d", type: "select", select: type ? { id: "t", name: type, color: "gray" } : null },
      Assignee: { id: "e", type: "people", people: assignes },
      "Demandé par": { id: "f", ...rt(demandeur) },
      Description: { id: "g", ...rt(description) },
      "Is this an Urgent Request ?": { id: "h", type: "checkbox", checkbox: urgent },
      "Slack Thread": { id: "i", ...rt(slack) },
      "Team Owner": { id: "j", type: "select", select: null },
      "Délai prise en charge (h ouvrées)": { id: "k", type: "number", number: prise },
      "Délai résolution (h ouvrées)": { id: "l", type: "number", number: resolution },
      "Created time": { id: "m", type: "created_time", created_time: cree },
    },
  };
}

/**
 * Les 34 ouvertes du 30/12 : 14 Sandbox, 2 Need info, 14 Acknowledged,
 * 4 In progress ; 3 importantes en Sandbox (#534 urgente, #538, #512) ;
 * par type Other 14, Technical Question 13, Devops 5, Database Update 2.
 */
export function ouvertes34() {
  const statuts = [...Array(14).fill("sandbox"), ...Array(2).fill("info"), ...Array(14).fill("ack"), ...Array(4).fill("progress")];
  const types = [...Array(14).fill("Other"), ...Array(13).fill("Technical Question"), ...Array(5).fill("Devops"), ...Array(2).fill("Database Update")];
  const speciales = { 534: { prio: "critique", urgent: true }, 538: { prio: "important" }, 512: { prio: "important" } };
  const prios = ["medium", "low", "nonprio", "triage"];
  const alice = personne("Alice Martin", "alice@exemple.com");
  const bob = personne("Bob Petit", "bob@exemple.com");
  const autres = Array.from({ length: 40 }, (_, i) => 501 + i).filter((n) => ![512, 534, 538].includes(n)).slice(0, 31);
  const ids = [534, 538, 512, ...autres];
  return ids.map((id, i) =>
    page({
      id,
      statut: statuts[i],
      type: types[(i * 7) % 34],
      prio: speciales[id]?.prio ?? prios[i % prios.length],
      urgent: Boolean(speciales[id]?.urgent),
      assignes: i % 5 === 0 ? [alice] : i % 5 === 1 ? [bob] : i % 11 === 2 ? [alice, bob] : [],
      cree: new Date(Date.UTC(2026, 11, 29 - i)).toISOString(),
    }),
  );
}
