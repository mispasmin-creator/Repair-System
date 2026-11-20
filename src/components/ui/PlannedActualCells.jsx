import React from "react";
import { TableHead, TableCell } from "./Table";
import { formatDateOnly } from "../../utils/dateUtils";

/**
 * Har page ke table me sabse last ke do column: Planned Date aur Actual Date.
 *  - ui/Table wale tables me:  <PlannedActualHeads />   aur  <PlannedActualCells planned={..} actual={..} />
 *  - seedhe <table><th>/<td> wale tables me `raw` prop lagao.
 *  - Pending tab me `plannedOnly` lagao (sirf Planned Date), History me dono.
 */
export const PlannedActualHeads = ({ raw = false, plannedOnly = false }) =>
  raw ? (
    <>
      <th className="px-4 py-3.5 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider whitespace-nowrap min-w-[120px]">Planned Date</th>
      {!plannedOnly && (
        <th className="px-4 py-3.5 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider whitespace-nowrap min-w-[120px]">Actual Date</th>
      )}
    </>
  ) : (
    <>
      <TableHead className="min-w-[120px]">Planned Date</TableHead>
      {!plannedOnly && <TableHead className="min-w-[120px]">Actual Date</TableHead>}
    </>
  );

export const PlannedActualCells = ({ planned, actual, raw = false, plannedOnly = false }) =>
  raw ? (
    <>
      <td className="px-4 py-3 text-sm text-gray-800 whitespace-nowrap">{formatDateOnly(planned)}</td>
      {!plannedOnly && (
        <td className="px-4 py-3 text-sm text-gray-800 whitespace-nowrap">{formatDateOnly(actual)}</td>
      )}
    </>
  ) : (
    <>
      <TableCell>{formatDateOnly(planned)}</TableCell>
      {!plannedOnly && <TableCell>{formatDateOnly(actual)}</TableCell>}
    </>
  );
