# NERV // MAGI-04
### Liquidity Radar — HackaIOL

NERV es un dashboard de gestión y análisis de liquidez que permite visualizar fondos disponibles, compromisos y acreditaciones futuras, y evaluar alternativas de colocación de saldo ocioso mediante cauciones.

## Funcionalidades

- Visualización de liquidez T+0, T+1, T+2 y T+3.
- Identificación de saldos comprometidos.
- Agenda de movimientos pendientes.
- Configuración de reserva de liquidez.
- Configuración de monto máximo por operación.
- Análisis de alternativas de cauciones.
- Cálculo de rendimientos estimados.
- Motor de planificación y simulación.
- Registro de ejecuciones.
- Health check de la aplicación.

## Tecnologías

- Next.js
- React
- TypeScript
- Tailwind CSS
- Node.js
- API REST de IOL Inversiones

## Arquitectura

- `src/app/`: interfaz y rutas API.
- `src/app/api/liquidity/`: consulta de liquidez.
- `src/app/api/bot/tick/`: simulación del motor.
- `src/app/api/health/`: estado del servicio.
- `src/lib/iol/`: integración con IOL.
- `src/lib/planLiquidity.ts`: motor de planificación.
- `src/lib/mock.ts`: datos de demostración.

## Instalación

Requisitos: Node.js y npm.

```bash
git clone https://github.com/brisadsx/hackaiol.git
cd hackaiol
npm install
