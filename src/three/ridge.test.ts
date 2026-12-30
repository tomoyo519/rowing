import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { COURSES, VENUES } from '../game/courses'
import { createCoursePath, pathPointAt } from '../game/coursePath'
import { World } from './world'

describe('먼 능선', () => {
  it('강이 굽어도 능선이 강 위로 넘어오지 않는다', () => {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), p = new THREE.Vector3()
    // 능선이 강에 가장 가까운 두 곳(사막·열대 섬)은 모든 코스, 나머지 장소는 코스 하나
    for (const venue of VENUES) {
      const courses = venue.biome === 'desert' || venue.biome === 'tropical' ? COURSES : COURSES.slice(0, 1)
      for (const base of courses) {
        const world = new World({ ...base, venue }, 'ridge')
        const path = createCoursePath(base.id)
        const hills: THREE.Mesh[] = []
        world.scene.traverse(o => { if (o.name === 'scenery:hills') hills.push(o as THREE.Mesh) })
        expect(hills.length).toBe(4)
        let gap = Infinity
        for (let distance = 0; distance <= 5880; distance += 840) {
          world.update(1, 1, distance, 6700, 0)
          for (const mesh of hills) {
            mesh.updateMatrix()
            const position = mesh.geometry.getAttribute('position'), index = mesh.geometry.index
            const count = index ? index.count : position.count
            for (let i = 0; i < count; i++) {
              const next = i % 3 === 2 ? i - 2 : i + 1
              a.fromBufferAttribute(position as THREE.BufferAttribute, index ? index.getX(i) : i)
              b.fromBufferAttribute(position as THREE.BufferAttribute, index ? index.getX(next) : next)
              for (const t of [0, 0.33, 0.67]) {
                p.lerpVectors(a, b, t).applyMatrix4(mesh.matrix)
                if (p.y < 0.9) continue
                const river = pathPointAt(path, p.x)
                gap = Math.min(gap, Math.abs(p.z - river.z) * Math.cos(river.heading))
              }
            }
          }
        }
        world.dispose()
        // 물가는 13.8m, 강둑의 나무와 소품은 그 뒤에 선다
        expect(gap, `${venue.id} ${base.id}`).toBeGreaterThan(25)
      }
    }
  }, 60000)
})
