"""Blind evaluation: map what the evaluator saw (left/right) to canonical A/B slots.

The evaluator only ever sees "Response 1" (left) and "Response 2" (right). Which
canonical response sits on the left is drawn once per assignment and stored, so the
server can translate the evaluator's display-relative answers back to A/B.
"""

import secrets
from enum import StrEnum

from app.models.enums import Preference, PresentedOrder, ResponseSlot


class Side(StrEnum):
    LEFT = "left"
    RIGHT = "right"


class DisplayPreference(StrEnum):
    LEFT_BETTER = "left_better"
    RIGHT_BETTER = "right_better"
    BOTH_GOOD = "both_good"
    BOTH_POOR = "both_poor"
    CANNOT_DETERMINE = "cannot_determine"


_SYMMETRIC = {
    DisplayPreference.BOTH_GOOD: Preference.BOTH_GOOD,
    DisplayPreference.BOTH_POOR: Preference.BOTH_POOR,
    DisplayPreference.CANNOT_DETERMINE: Preference.CANNOT_DETERMINE,
}


def draw_presented_order(blind_mode: bool) -> PresentedOrder:
    """Random order in blind mode (unpredictable, so not `random`); fixed A-left otherwise."""
    if not blind_mode:
        return PresentedOrder.AB
    return secrets.choice([PresentedOrder.AB, PresentedOrder.BA])


def slot_for_side(order: PresentedOrder, side: Side) -> ResponseSlot:
    left, right = ResponseSlot(order.value[0]), ResponseSlot(order.value[1])
    return left if side is Side.LEFT else right


def side_for_slot(order: PresentedOrder, slot: ResponseSlot) -> Side:
    return Side.LEFT if slot_for_side(order, Side.LEFT) is slot else Side.RIGHT


def to_canonical(order: PresentedOrder, choice: DisplayPreference) -> Preference:
    if choice in _SYMMETRIC:
        return _SYMMETRIC[choice]
    side = Side.LEFT if choice is DisplayPreference.LEFT_BETTER else Side.RIGHT
    winner = slot_for_side(order, side)
    return Preference.A_BETTER if winner is ResponseSlot.A else Preference.B_BETTER


def to_display(order: PresentedOrder, preference: Preference) -> DisplayPreference:
    for display, canonical in _SYMMETRIC.items():
        if preference is canonical:
            return display
    winner = ResponseSlot.A if preference is Preference.A_BETTER else ResponseSlot.B
    side = side_for_slot(order, winner)
    return DisplayPreference.LEFT_BETTER if side is Side.LEFT else DisplayPreference.RIGHT_BETTER
