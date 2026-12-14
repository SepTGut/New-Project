import { OpnameItem, WplBuildingRekap, escapeCsvCell } from '@app/shared/browser';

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
