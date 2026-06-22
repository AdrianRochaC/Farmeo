import React from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';

/**
 * Barras apiladas por usuario: cursos sin empezar / en progreso / finalizados.
 */
const UserCourseStatusChart = ({ data }) => {
  const chartData = (data || [])
    .map((row) => {
      const sinEmpezar = Number(row.sinEmpezar) || 0;
      const enProgreso = Number(row.enProgreso) || 0;
      const completados = Number(row.completados) || 0;
      return {
        name: row.nombre,
        sinEmpezar,
        enProgreso,
        completados,
        total: sinEmpezar + enProgreso + completados,
      };
    })
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);

  const CustomTooltip = ({ active, payload }) => {
    if (active && payload && payload.length) {
      const p = payload[0].payload;
      return (
        <div
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-primary)',
            borderRadius: 'var(--radius-small)',
            padding: '0.75rem',
            boxShadow: 'var(--shadow-medium)',
          }}
        >
          <p style={{ margin: 0, fontWeight: 600, color: 'var(--text-primary)' }}>{p.name}</p>
          <p style={{ margin: '0.25rem 0 0 0', color: '#94a3b8' }}>Sin empezar: {p.sinEmpezar}</p>
          <p style={{ margin: '0.25rem 0 0 0', color: '#3b82f6' }}>En progreso: {p.enProgreso}</p>
          <p style={{ margin: '0.25rem 0 0 0', color: '#10b981' }}>Finalizados: {p.completados}</p>
          <p style={{ margin: '0.35rem 0 0 0', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
            Total cursos: {p.total}
          </p>
        </div>
      );
    }
    return null;
  };

  if (!chartData.length) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '350px',
          color: 'var(--text-secondary)',
          fontSize: '1rem',
        }}
      >
        No hay datos de cursos por usuario para mostrar
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={Math.max(320, chartData.length * 52)}>
      <BarChart
        data={chartData}
        layout="vertical"
        margin={{ top: 8, right: 24, left: 8, bottom: 8 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border-secondary)" />
        <XAxis type="number" tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} allowDecimals={false} />
        <YAxis
          type="category"
          dataKey="name"
          tick={{ fill: 'var(--text-primary)', fontSize: 11 }}
          width={140}
        />
        <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgba(59, 130, 246, 0.08)' }} />
        <Legend
          verticalAlign="top"
          height={32}
          formatter={(value) => <span style={{ color: 'var(--text-primary)', fontSize: '0.85rem' }}>{value}</span>}
        />
        <Bar dataKey="sinEmpezar" name="Sin empezar" fill="#94a3b8" barSize={14} radius={[0, 4, 4, 0]} />
        <Bar dataKey="enProgreso" name="En progreso" fill="#3b82f6" barSize={14} radius={[0, 4, 4, 0]} />
        <Bar dataKey="completados" name="Finalizados" fill="#10b981" barSize={14} radius={[0, 4, 4, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
};

export default UserCourseStatusChart;
