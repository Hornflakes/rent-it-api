import { randomUUID } from 'crypto';
import { Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { setTimeout as sleep } from 'timers/promises';
import { getUser } from '../middleware/verifyAccessToken';
import Car from '../models/car';
import Order from '../models/order';

const overlapping = (pickDate: Date | string, leaveDate: Date | string, excludeId: unknown) => ({
  _id: { $ne: excludeId },
  carId: { $nin: [null, ''] },
  pickDate: { $lte: leaveDate },
  leaveDate: { $gte: pickDate },
});

const LOCK_TTL_MS = 5 * 1000;
const LOCK_RETRY_MS = 50;
const LOCK_ATTEMPTS = 40;

const withCarLock = async <T>(carId: string, book: () => Promise<T>): Promise<T | undefined> => {
  const lockId = randomUUID();

  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt++) {
    const now = new Date();
    const { matchedCount } = await Car.updateOne(
      { _id: carId, lockedUntil: { $not: { $gt: now } } },
      { lockId, lockedUntil: new Date(now.getTime() + LOCK_TTL_MS) }
    );

    if (matchedCount === 1) {
      try {
        return await book();
      } finally {
        await Car.updateOne({ _id: carId, lockId }, { $unset: { lockId: 1, lockedUntil: 1 } });
      }
    }

    await sleep(LOCK_RETRY_MS);
  }

  return undefined;
};

const getOrders = async (request: Request, response: Response) => {
  const orders = await Order.find({ userId: getUser(request).id });
  return response.status(200).json(orders);
};

const getAvailableCars = async (request: Request, response: Response) => {
  const order = await Order.findOne({ _id: request.params.id, userId: getUser(request).id });
  if (!order) {
    return response.status(404).json({ message: 'Order not found' });
  }

  const bookedCarIds: string[] = await Order.distinct('carId', overlapping(order.pickDate, order.leaveDate, order._id));
  const cars = await Car.find({ _id: { $nin: bookedCarIds.filter((carId) => isValidObjectId(carId)) } });
  return response.status(200).json(cars);
};

const addOrder = async (request: Request, response: Response) => {
  const { carId, ...fields } = request.body;
  const order = await Order.create({ ...fields, userId: getUser(request).id });
  return response.status(201).json(order);
};

const updateOrder = async (request: Request, response: Response) => {
  const userId = getUser(request).id;
  const { _id, ...changes } = request.body;

  const existing = await Order.findOne({ _id, userId });
  if (!existing) {
    return response.status(404).json({ message: 'Order not found' });
  }

  const save = async () => {
    const order = await Order.findOneAndUpdate(
      { _id, userId },
      { ...changes, userId },
      { new: true, runValidators: true }
    );
    if (!order) {
      return response.status(404).json({ message: 'Order not found' });
    }
    return response.status(200).json(order);
  };

  const carId = changes.carId ?? existing.carId;
  if (!carId) {
    return save();
  }
  if (!(await Car.exists({ _id: carId }))) {
    return response.status(404).json({ message: 'Car not found' });
  }

  const booked = await withCarLock(carId, async () => {
    const taken = await Order.exists({
      ...overlapping(changes.pickDate ?? existing.pickDate, changes.leaveDate ?? existing.leaveDate, _id),
      carId,
    });
    if (taken) {
      return response.status(409).json({ message: 'Car not available' });
    }
    return save();
  });

  return booked ?? response.status(503).json({ message: 'Car is being booked, try again' });
};

const deleteOrder = async (request: Request, response: Response) => {
  const { deletedCount } = await Order.deleteOne({ _id: request.body._id, userId: getUser(request).id });
  if (!deletedCount) {
    return response.status(404).json({ message: 'Order not found' });
  }
  return response.status(204).end();
};

export default { getOrders, getAvailableCars, addOrder, updateOrder, deleteOrder };
