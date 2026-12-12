# NERV // MAGI-04
### Liquidity Radar — HackaIOL

NERV es un dashboard de gestión y análisis de liquidez diseñado para visualizar fondos disponibles, compromisos y acreditaciones futuras, y evaluar alternativas de colocación de saldo ocioso mediante cauciones.

El objetivo es transformar información financiera dispersa en una herramienta clara para analizar la liquidez disponible y simular decisiones de colocación.

## ¿Qué permite hacer?

- Visualizar liquidez disponible en T+0, T+1, T+2 y T+3.
- Identificar saldos comprometidos y movimientos pendientes.
- Configurar un porcentaje de reserva de liquidez.
- Establecer un monto máximo por operación.
- Analizar alternativas de cauciones según plazo, tasa y volumen disponible.
- Calcular rendimientos estimados.
- Ejecutar simulaciones mediante un motor de planificación.
- Consultar el estado del servicio mediante un endpoint de health check.

## Tecnologías

- Next.js
- React
- TypeScript
- Tailwind CSS
- Node.js
- API REST de IOL Inversiones

## Arquitectura

- `src/app/`: interfaz y rutas API.
- `src/app/api/liquidity/`: consulta de información de liquidez.
- `src/app/api/bot/tick/`: ejecución del motor de simulación.
- `src/app/api/health/`: health check.
- `src/lib/iol/`: cliente e integración con IOL.
- `src/lib/planLiquidity.ts`: motor de planificación de liquidez.
- `src/lib/mock.ts`: datos ficticios para demostración.

## Instalación local

Requisitos:
- Node.js
- npm

Clonar el repositorio:

```bash
git clone https://github.com/brisadsx/hackaiol.git
cd hackaiol
npm install
