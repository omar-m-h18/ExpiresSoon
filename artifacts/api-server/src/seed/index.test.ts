import { describe, it, expect, vi, beforeEach } from "vitest";

interface StoredRow {
  id: string;
  ownerId: string;
  title: string;
  category: string | null;
  expirationDate: string;
  notes: string | null;
}

interface OwnerCondition {
  col: string;
  ownerId: string;
}

const state = vi.hoisted(() => ({
  rows: [] as StoredRow[],
  transactionCount: 0,
  failOnDelete: false,
  failOnInsert: false,
}));

vi.mock("drizzle-orm", () => ({
  eq: (col: string, ownerId: string): OwnerCondition => ({ col, ownerId }),
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }),
}));

vi.mock("@workspace/db", () => {
  const makeExecutor = (getRows: () => StoredRow[], setRows: (next: StoredRow[]) => void) => ({
    execute: async () => [],
    select: () => ({
      from: () => ({
        where: (cond: OwnerCondition) => ({
          limit: async (n: number) =>
            getRows()
              .filter((r) => r.ownerId === cond.ownerId)
              .slice(0, n)
              .map((r) => ({ id: r.id })),
        }),
      }),
    }),
    delete: () => ({
      where: async (cond: OwnerCondition) => {
        if (state.failOnDelete) {
          throw new Error("delete failed");
        }
        setRows(getRows().filter((r) => r.ownerId !== cond.ownerId));
      },
    }),
    insert: () => ({
      values: async (newRows: Array<Omit<StoredRow, "id">>) => {
        if (state.failOnInsert) {
          throw new Error("insert failed");
        }
        const appended = newRows.map((row, idx) => ({
          id: `row-${getRows().length + idx + 1}`,
          ...row,
        }));
        setRows([...getRows(), ...appended]);
      },
    }),
  });

  const rootExecutor = makeExecutor(
    () => state.rows,
    (next) => {
      state.rows = next;
    },
  );

  return {
    itemsTable: {
      id: "id",
      ownerId: "ownerId",
    },
    db: {
      ...rootExecutor,
      transaction: async <T>(fn: (tx: typeof rootExecutor) => Promise<T>): Promise<T> => {
        state.transactionCount += 1;
        let working = state.rows.map((r) => ({ ...r }));
        const tx = makeExecutor(
          () => working,
          (next) => {
            working = next;
          },
        );
        const result = await fn(tx);
        state.rows = working;
        return result;
      },
    },
  };
});

import { clearRoom, resetRoom, seedRoomIfEmpty } from "./index";

describe("seed / resetRoom", () => {
  beforeEach(() => {
    state.rows = [];
    state.transactionCount = 0;
    state.failOnDelete = false;
    state.failOnInsert = false;
  });

  it("clears the old room and seeds the new room inside a single transaction", async () => {
    state.rows = [
      {
        id: "a-1",
        ownerId: "room-a",
        title: "Old item",
        category: "Document",
        expirationDate: "2027-01-01",
        notes: null,
      },
      {
        id: "c-1",
        ownerId: "room-c",
        title: "Other visitor item",
        category: null,
        expirationDate: "2027-02-01",
        notes: null,
      },
    ];

    await resetRoom("room-a", "room-b");

    expect(state.transactionCount).toBe(1);
    expect(state.rows.filter((r) => r.ownerId === "room-a")).toEqual([]);
    expect(state.rows.filter((r) => r.ownerId === "room-b")).toHaveLength(4);
    expect(state.rows.filter((r) => r.ownerId === "room-c")).toHaveLength(1);
  });

  it("rolls back deletion of the old room if seeding the new room fails", async () => {
    state.rows = [
      {
        id: "a-1",
        ownerId: "room-a",
        title: "Keep me on failure",
        category: "Document",
        expirationDate: "2027-01-01",
        notes: null,
      },
    ];
    state.failOnInsert = true;

    await expect(resetRoom("room-a", "room-b")).rejects.toThrow("insert failed");

    expect(state.transactionCount).toBe(1);
    expect(state.rows.filter((r) => r.ownerId === "room-a")).toHaveLength(1);
    expect(state.rows.filter((r) => r.ownerId === "room-a")[0].title).toBe("Keep me on failure");
    expect(state.rows.filter((r) => r.ownerId === "room-b")).toEqual([]);
  });

  it("leaves the old room intact if clearing it fails", async () => {
    state.rows = [
      {
        id: "a-1",
        ownerId: "room-a",
        title: "Still here",
        category: null,
        expirationDate: "2027-01-01",
        notes: null,
      },
    ];
    state.failOnDelete = true;

    await expect(resetRoom("room-a", "room-b")).rejects.toThrow("delete failed");

    expect(state.rows.filter((r) => r.ownerId === "room-a")).toHaveLength(1);
    expect(state.rows.filter((r) => r.ownerId === "room-b")).toEqual([]);
  });

  it("re-seeds when oldOwnerId and newOwnerId are identical", async () => {
    state.rows = [
      {
        id: "a-1",
        ownerId: "room-a",
        title: "Custom item",
        category: null,
        expirationDate: "2027-01-01",
        notes: null,
      },
    ];

    await resetRoom("room-a", "room-a");

    const roomRows = state.rows.filter((r) => r.ownerId === "room-a");
    expect(roomRows).toHaveLength(4);
    expect(roomRows.some((r) => r.title === "Custom item")).toBe(false);
  });

  it("seedRoomIfEmpty skips already-populated rooms and seeds empty ones once", async () => {
    await seedRoomIfEmpty("room-x");
    expect(state.rows.filter((r) => r.ownerId === "room-x")).toHaveLength(4);
    expect(state.transactionCount).toBe(1);

    await seedRoomIfEmpty("room-x");
    expect(state.rows.filter((r) => r.ownerId === "room-x")).toHaveLength(4);
    expect(state.transactionCount).toBe(1);
  });

  it("clearRoom removes only the target room", async () => {
    state.rows = [
      {
        id: "a-1",
        ownerId: "room-a",
        title: "A",
        category: null,
        expirationDate: "2027-01-01",
        notes: null,
      },
      {
        id: "b-1",
        ownerId: "room-b",
        title: "B",
        category: null,
        expirationDate: "2027-01-01",
        notes: null,
      },
    ];

    await clearRoom("room-a");

    expect(state.rows.map((r) => r.id)).toEqual(["b-1"]);
  });
});
