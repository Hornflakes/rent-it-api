import { Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { getUser } from '../middleware/verifyAccessToken';
import Car from '../models/car';
import Order from '../models/order';

const overlapping = (pickDate: Date | string, leaveDate: Date | string, excludeId: unknown) => ({
  _id: { $ne: excludeId },
  carId: { $nin: [null, ''] },
  pickDate: { $lte: leaveDate },
  leaveDate: { $gte: pickDate },
});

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
  const order = await Order.create({ ...request.body, userId: getUser(request).id });
  return response.status(201).json(order);
};

const updateOrder = async (request: Request, response: Response) => {
  const userId = getUser(request).id;
  const { _id, ...changes } = request.body;

  const existing = await Order.findOne({ _id, userId });
  if (!existing) {
    return response.status(404).json({ message: 'Order not found' });
  }

  const carId = changes.carId ?? existing.carId;
  if (carId) {
    const taken = await Order.exists({
      ...overlapping(changes.pickDate ?? existing.pickDate, changes.leaveDate ?? existing.leaveDate, _id),
      carId,
    });
    if (taken) {
      return response.status(409).json({ message: 'Car not available' });
    }
  }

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

const deleteOrder = async (request: Request, response: Response) => {
  const { deletedCount } = await Order.deleteOne({ _id: request.body._id, userId: getUser(request).id });
  if (!deletedCount) {
    return response.status(404).json({ message: 'Order not found' });
  }
  return response.status(204).end();
};

export default { getOrders, getAvailableCars, addOrder, updateOrder, deleteOrder };
