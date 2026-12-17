# Hito N: título

| Creado | Inicio | Fin | Puntos |
|---|---|---|---|
| AAAA-MM-DD | | | |

**Objetivo:** qué podrá hacer el usuario al terminar que hoy no puede.
**Fuera de alcance:** qué no se toca en este hito.
**Rama:** `hito-N`, la única del hito. Se queda en local y se sube al terminarlo, con un solo PR
**Contexto:** issues, decisiones (D-xx) o pantallas relacionadas.

## Registro

Una fila por tarea. De aquí salen las gráficas de la memoria, así que no se cambian las columnas ni el formato.

| ID | Tarea | Responsable | Puntos | Creada | Inicio | Aprobada | Integrada | Vueltas | PR |
|---|---|---|---|---|---|---|---|---|---|
| N.1 | | agentes | | AAAA-MM-DD | | | | 0 | |

- **Puntos:** 1 = trivial, 2 = pequeña, 3 = media, 5 = grande, 8 = hay que dividirla. Se fijan antes de empezar y no se cambian después.
- **Creada:** cuando se escribe. **Inicio:** al lanzar el primer agente. **Aprobada:** al terminar el bucle. **Integrada:** al entrar en `main`, que es la fecha en la que queda implementada.
- Todas las tareas de un hito entran en `main` con el mismo PR. Para ver el avance día a día en las gráficas se usa «Aprobada».
- **Fin del hito:** la última fecha de «Integrada».

## Tarea N.1: título
- **Sensible:** sí | no
- **Estado:** pendiente | en curso | aprobada | integrada | parada

Criterios de aceptación (se responden con sí o no):
- [ ] Dado ..., cuando ..., entonces ...
- [ ] Error: si ..., responde ... con el mensaje «...»
- [ ] Permisos: ... no puede ...

Interfaz (rutas o funciones, entradas, salidas y errores):

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):

## Terminado cuando
- [ ] Todas las tareas están aprobadas y `npm test` pasa.
- [ ] Jesús lo ha probado a mano y lo ha integrado.
- [ ] El registro tiene todas las fechas.
