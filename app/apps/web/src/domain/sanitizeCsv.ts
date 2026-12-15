import { OpnameItem, ProcurementItem, WplBuildingRekap, escapeCsvCell } from '@app/shared/browser';

export function buildOpnameCsv(items: OpnameItem[]): string {
  const headers = [
    'No',
    'Id',
    'Lokasi',
    'Kode Material',
    'Spesification',
    'Status',
    'Qty',
    'UoM',
    'Description',
    'Latest Update',
    'By',
    'Foto'
  ];

  const rows = items.map((item) =>
    [
      item.no,
      item.id,
      item.lokasi,
      item.kodeMaterial,
      item.spesification,
      item.statusLabel || item.status,
      item.qty,
      item.uom,
      item.description,
      item.latestUpdate,
      item.by,
      item.foto
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function buildWplRekapCsv(rows: WplBuildingRekap[]): string {
  const headers = [
    'Gedung',
    'Total Titik',
    'Titik Dilaporkan',
    'Total Laporan',
    'Rata-Rata Progres (%)',
    'Latest Progres Avg (%)'
  ];

  const lines = rows.map((row) =>
    [
      row.gedung,
      row.totalTitik,
      row.titikDilaporkan,
      row.laporan,
      row.rataRataProgres ?? '',
      row.latestProgresAvg ?? ''
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.map(escapeCsvCell).join(','), ...lines].join('\r\n');
}

export function buildProcurementCsv(items: ProcurementItem[]): string {
  const headers = [
    'Kode Material',
    'Bangunan',
    'Description',
    'SpecTech / Material',
    'Qty BOM',
    'Unit',
    'Rev',
    'Qty PR',
    'Nomor PR',
    'Tanggal PR',
    'Target ETA',
    'Nomor PO',
    'Status PO',
    'ETA PO',
    'Status Kedatangan',
    'Tanggal Kedatangan',
    'Qty Kedatangan',
    'Deviasi'
  ];

  const rows = items.map((item) =>
    [
      item.kodeMaterial,
      item.bangunan,
      item.description,
      item.specTech,
      item.qtyBom ?? '',
      item.unit,
      item.rev,
      item.qtyPr ?? '',
      item.nomorPr,
      item.tanggalPr,
      item.targetEta,
      item.nomorPo,
      item.statusPo,
      item.etaPo,
      item.statusKedatangan,
      item.tanggalKedatangan,
      item.qtyKedatangan ?? '',
      item.deviasi ?? ''
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    URL.revokeObjectURL(url);
  }
}
