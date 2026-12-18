import { HSR_TABLES } from "../../config/hsrTables.js";
import { TABLE_STATUS } from "../../config/tableStatus.js";

export function completeSeatingSnapshot(tables) {
  return Array.isArray(tables) && HSR_TABLES.every(table =>
    tables.some(row => row.id === table.id && Object.hasOwn(TABLE_STATUS, row.status_key)));
}

export function seatingTargets(tables, { table_id = "ANY", table_type = "ANY", booking_id } = {}) {
  if (!completeSeatingSnapshot(tables)) return [];
  const requestedId = String(table_id).toLowerCase();
  const requestedType = String(table_type).toUpperCase();
  return HSR_TABLES.filter(table => (requestedId === "any" || table.id === requestedId)
    && (requestedType === "ANY" || table.type === requestedType))
    .map(table => ({ table, state: tables.find(row => row.id === table.id) }))
    .filter(({ state }) => !state.session && !state.maintenance && (
      state.status_key === "available" || (
        state.status_key === "reserved" && booking_id != null && state.booking?.id != null
        && String(state.booking.id) === String(booking_id)
      )
    ));
}
