/** A singly linked list with pointers: removal through a pointer to the link, so the head is not a special case. */
class Node(public value: int, public next: ?*Node = None);

/** A list that owns its nodes. */
class List {
    head: ?*Node = None;

    /** Adds a value at the front. */
    push(value: int) {
        this.head = &Node(value, this.head);
    }

    /** Removes the first node holding `value`; false when there is none. */
    remove(value: int): bool {
        let link: *?*Node = &this.head;
        while (*link is Some(let n)) {
            if (n.value == value) {
                *link = n.next;
                return true;
            }
            link = &n.next;
        }
        false
    }

    /** Reverses the list in place by turning each link around. */
    reverse() {
        let prev: ?*Node = None;
        let cur = this.head;
        while (cur is Some(let n)) {
            let next = n.next;
            n.next = prev;
            prev = Some(n);
            cur = next;
        }
        this.head = prev;
    }

    /** The middle node: one pointer moves two steps for each step of the other. */
    middle(): ?*Node {
        let slow = this.head;
        let fast = this.head;
        while (fast is Some(let f) && f.next is Some(let f2)) {
            fast = f2.next;
            slow = (slow orelse return None).next;
        }
        slow
    }

    operator for(): Iterator<int> {
        let cur = this.head;
        while (cur is Some(let n)) {
            yield n.value;
            cur = n.next;
        }
    }
}
