"use client";

import { useState } from "react";

type Role = "seller" | "manager";
type Person = { name: string; phone: string; role: Role };

/** Parses the stored "Name; phone; vendedor|gestor" lines. */
function parse(value: string): Person[] {
  return value
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = "", phone = "", role = ""] = line.split(";").map((p) => p.trim());
      return { name, phone: formatPhone(phone), role: role.toLowerCase().startsWith("g") ? "manager" : "seller" };
    });
}

/** Local digits only, without the 55 country code. */
function localDigits(input: string): string {
  let d = input.replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  return d.slice(0, 11);
}

/** "77981587347" → "(77) 98158-7347" while typing. */
function formatPhone(input: string): string {
  const d = localDigits(input);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  const ddd = d.slice(0, 2);
  const rest = d.slice(2);
  if (rest.length <= 4) return `(${ddd}) ${rest}`;
  const split = rest.length > 8 ? 5 : 4;
  return `(${ddd}) ${rest.slice(0, split)}-${rest.slice(split)}`;
}

const phoneProblem = (phone: string) => {
  const n = localDigits(phone).length;
  if (n === 0) return null;
  return n === 10 || n === 11 ? null : "Número incompleto: DDD + número";
};

const empty = (role: Role = "seller"): Person => ({ name: "", phone: "", role });

/** Client mode plus the people who get notices, as rows. Submits the same text format as before. */
export function TeamFields({ initialMode, initialPeople, editing }: { initialMode: string; initialPeople: string; editing: boolean }) {
  const [mode, setMode] = useState(initialMode === "solo" ? "solo" : "team");
  const [people, setPeople] = useState<Person[]>(() => {
    const list = parse(initialPeople);
    return list.length ? list : [empty()];
  });
  const solo = mode === "solo";
  const shown = solo ? people.slice(0, 1) : people;

  const update = (i: number, patch: Partial<Person>) => setPeople((list) => list.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const serialized = shown
    .filter((p) => p.name.trim() || p.phone.trim())
    .map((p) => `${p.name.trim()}; ${p.phone}; ${solo || p.role === "seller" ? "vendedor" : "gestor"}`)
    .join("\n");

  return (
    <>
      <label className="field">
        <span>Quem atende</span>
        <select name="mode" value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="team">Equipe de vendedores</option>
          <option value="solo">O próprio dono</option>
        </select>
      </label>

      <div className="field people-field">
        <span>{solo ? "Dono do negócio" : "Pessoas que recebem avisos"}</span>
        <input type="hidden" name="people" value={serialized} />
        <div className={`people ${solo ? "is-solo" : ""}`}>
          <div className="people-head" aria-hidden>
            <span>Nome</span>
            <span>WhatsApp</span>
            {!solo && <span>Função</span>}
          </div>
          {shown.map((p, i) => {
            const problem = phoneProblem(p.phone);
            return (
              <div className="person" key={i}>
                <input
                  value={p.name}
                  onChange={(e) => update(i, { name: e.target.value })}
                  placeholder={solo ? "Nome do dono" : i === 0 ? "Bia" : "Nome"}
                  aria-label={`Nome da pessoa ${i + 1}`}
                  required
                />
                <div className="person-phone">
                  <input
                    value={p.phone}
                    onChange={(e) => update(i, { phone: formatPhone(e.target.value) })}
                    placeholder="(77) 99999-0001"
                    inputMode="tel"
                    aria-label={`WhatsApp da pessoa ${i + 1}`}
                    aria-invalid={Boolean(problem)}
                    required
                  />
                  {problem && <small className="error">{problem}</small>}
                </div>
                {!solo && (
                  <select value={p.role} onChange={(e) => update(i, { role: e.target.value as Role })} aria-label={`Função da pessoa ${i + 1}`}>
                    <option value="seller">Vendedor</option>
                    <option value="manager">Gestor</option>
                  </select>
                )}
                {!solo && people.length > 1 && (
                  <button type="button" className="linklike small" onClick={() => setPeople((list) => list.filter((_, j) => j !== i))}>
                    Remover
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {!solo && (
          <div>
            <button type="button" className="button secondary small-button" onClick={() => setPeople((list) => [...list, empty()])}>
              Adicionar pessoa
            </button>
          </div>
        )}
        <small>
          {solo
            ? "O dono recebe todos os leads, os lembretes e o relatório semanal no WhatsApp."
            : "Vendedores recebem os leads em rodízio; o gestor recebe os alertas de atraso e o relatório semanal."}
          {editing && !solo && " Quem sair da lista para de receber avisos, e os leads abertos dessa pessoa passam para o próximo do rodízio."}
        </small>
      </div>
    </>
  );
}
